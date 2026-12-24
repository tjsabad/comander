/**
 * Script Executor - runs scripts as VS Code tasks, each in its own terminal
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.7, 2.8, 3.2, 3.3
 */

import * as os from 'os';
import * as vscode from 'vscode';
import { IScriptExecutor, ScriptItem, ExecutionResult } from './types';
import { generateScriptId } from './utils';

/**
 * Tracks execution state for a single script
 */
interface ExecutionState {
  execution?: vscode.TaskExecution;
  script: ScriptItem;
  startTime: number;
  statusBarItem?: vscode.StatusBarItem;
}

/** Task type used to recognise our own runs in task events */
const TASK_TYPE = 'comander';

/**
 * ScriptExecutor manages script execution
 * - Runs each script as a VS Code task, which reports when the command itself ends
 *   (a plain terminal only reports when it is closed)
 * - Tracks active executions to prevent concurrent runs
 * - Constructs npm commands with proper parameter formatting
 * - Captures exit codes
 * - Checks npm availability before first execution
 */
export class ScriptExecutor implements IScriptExecutor {
  /** Map of scriptId to execution state */
  private activeExecutions: Map<string, ExecutionState> = new Map();

  /** Runs already matched to an execute() call, so late events aren't taken for a newer run */
  private seenExecutions = new WeakSet<vscode.TaskExecution>();

  /** Most recently executed script (for keyboard shortcut) */
  private mostRecentScript: ScriptItem | null = null;

  /** Whether npm availability has been checked */
  private npmChecked = false;

  /** Whether npm is available in PATH */
  private npmAvailable = false;

  /**
   * Execute a script with optional parameters
   * Requirements: 2.1, 2.2, 2.3, 2.4, 2.8, 3.2, 3.3
   */
  async execute(
    script: ScriptItem,
    parameters?: string
  ): Promise<ExecutionResult> {
    const scriptId = generateScriptId(script);
    const startTime = Date.now();

    // Check if script is already executing (Requirement 2.5)
    if (this.isExecuting(scriptId)) {
      throw new Error(`Script "${script.label}" is already executing`);
    }

    // Check npm availability before first execution (Requirement 2.7)
    if (!this.npmChecked) {
      await this.checkNpmAvailability();
    }

    if (!this.npmAvailable) {
      throw new Error(
        'npm is not available in PATH. Please install Node.js and npm.'
      );
    }

    // Construct command with proper format (Requirements 3.2, 3.3)
    const command = this.constructCommand(script, parameters);

    // Create a task with its own terminal for this script (Requirements 2.2, 2.8)
    const folder = vscode.workspace.workspaceFolders?.[0];
    const task = new vscode.Task(
      { type: TASK_TYPE, scriptId },
      folder ?? vscode.TaskScope.Global,
      script.label,
      'Comander',
      new vscode.ShellExecution(command, {
        // Tasks need a folder to start in, even when none is open in VS Code
        cwd: !folder
          ? os.homedir()
          : script.projectPath
            ? folder.uri.fsPath + '/' + script.projectPath
            : folder.uri.fsPath,
      }),
      []
    );
    task.presentationOptions = {
      reveal: vscode.TaskRevealKind.Always,
      panel: vscode.TaskPanelKind.Dedicated,
      focus: true,
      clear: true,
      showReuseMessage: false,
    };

    // Create and show status bar item (Requirement 7.8)
    const statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );
    statusBarItem.text = `$(sync~spin) Running: ${script.label}`;
    statusBarItem.tooltip = `Executing script: ${script.label}`;
    statusBarItem.show();

    // Track execution state
    const state: ExecutionState = { script, startTime, statusBarItem };
    this.activeExecutions.set(scriptId, state);

    // Store as most recent script (Requirement 7.2)
    this.mostRecentScript = script;

    const own = new WeakSet<vscode.TaskExecution>();
    const claim = (execution: vscode.TaskExecution) => {
      own.add(execution);
      this.seenExecutions.add(execution);
    };

    const disposables: vscode.Disposable[] = [];
    try {
      // Listen before starting, so a command that ends at once isn't missed (Requirement 2.4)
      const ended = new Promise<number>((resolve) => {
        const isThisRun = (execution: vscode.TaskExecution) => {
          const { type, scriptId: id } = execution.task.definition;
          if (type !== TASK_TYPE || id !== scriptId) {
            return false;
          }
          // An earlier run of the same script can still send its end event now
          if (this.seenExecutions.has(execution) && !own.has(execution)) {
            return false;
          }
          claim(execution);
          return true;
        };

        disposables.push(
          vscode.tasks.onDidEndTaskProcess((e) => {
            if (isThisRun(e.execution)) {
              // No exit code means it was stopped before finishing
              resolve(e.exitCode ?? 1);
            }
          }),
          // Covers tasks whose process never started, for example a missing folder.
          // The delay lets a real exit code arrive first.
          vscode.tasks.onDidEndTask((e) => {
            if (isThisRun(e.execution)) {
              setTimeout(() => resolve(1), 500);
            }
          })
        );
      });

      // Show the terminal and run the command (Requirement 2.3)
      state.execution = await vscode.tasks.executeTask(task);
      claim(state.execution);
      const exitCode = await ended;

      return {
        success: exitCode === 0,
        exitCode,
        duration: Date.now() - startTime,
        scriptName: script.label,
      };
    } finally {
      // Clear status bar indicator (Requirement 7.8) and stop tracking this run
      disposables.forEach((d) => d.dispose());
      statusBarItem.dispose();
      if (this.activeExecutions.get(scriptId) === state) {
        this.activeExecutions.delete(scriptId);
      }
    }
  }

  /**
   * Check if a script is currently executing
   * Requirement: 2.5
   */
  isExecuting(scriptId: string): boolean {
    return this.activeExecutions.has(scriptId);
  }

  /**
   * Terminate an executing script
   */
  terminate(scriptId: string): void {
    const state = this.activeExecutions.get(scriptId);
    if (state) {
      // Dispose status bar item (Requirement 7.8)
      if (state.statusBarItem) {
        state.statusBarItem.dispose();
      }
      state.execution?.terminate();
      this.activeExecutions.delete(scriptId);
    }
  }

  /**
   * Get the most recently executed script
   * Requirement: 7.2
   */
  getMostRecentScript(): ScriptItem | null {
    return this.mostRecentScript;
  }

  /**
   * Construct npm command with proper format
   * Requirements: 3.2, 3.3
   * Format: npm run <scriptName> -- <parameters>
   */
  private constructCommand(script: ScriptItem, parameters?: string): string {
    if (script.type === 'custom-script') {
      // Custom scripts use the command directly
      if (parameters && parameters.trim().length > 0) {
        return `${script.command} ${parameters}`;
      }
      return script.command || '';
    }

    // npm scripts use "npm run" format
    const baseCommand = `npm run ${script.label}`;

    // Add parameters after double-dash separator if provided (Requirement 3.3)
    if (parameters && parameters.trim().length > 0) {
      return `${baseCommand} -- ${parameters}`;
    }

    return baseCommand;
  }

  /**
   * Check if npm is available in system PATH
   * Requirement: 2.7
   */
  private async checkNpmAvailability(): Promise<void> {
    this.npmChecked = true;

    try {
      // Try to run npm --version to check availability
      const result = await new Promise<boolean>((resolve) => {
        const terminal = vscode.window.createTerminal({
          name: 'npm-check',
          hideFromUser: true,
        });

        terminal.sendText('npm --version && exit 0 || exit 1');

        const disposable = vscode.window.onDidCloseTerminal(
          (closedTerminal) => {
            if (closedTerminal === terminal) {
              const exitCode = closedTerminal.exitStatus?.code ?? 1;
              disposable.dispose();
              resolve(exitCode === 0);
            }
          }
        );

        // Timeout after 5 seconds
        setTimeout(() => {
          terminal.dispose();
          disposable.dispose();
          resolve(false);
        }, 5000);
      });

      this.npmAvailable = result;
    } catch (error) {
      this.npmAvailable = false;
    }
  }
}
