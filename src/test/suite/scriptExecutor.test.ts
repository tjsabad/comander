/**
 * Unit tests for ScriptExecutor
 * Task 5.1 implementation tests
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 3.2, 3.3
 */

import { expect } from 'chai';
import * as os from 'os';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { ScriptExecutor } from '../../scriptExecutor';
import { ScriptItem } from '../../types';
import { generateScriptId } from '../../utils';
import { fakeTasks, skipNpmCheck } from './fakeTasks';

describe('ScriptExecutor', () => {
  let executor: ScriptExecutor;
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    executor = new ScriptExecutor();
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('Command Construction', () => {
    it('should construct npm command without parameters', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      // Access private method through reflection for testing
      const command = (executor as any).constructCommand(script);
      expect(command).to.equal('npm run build');
    });

    it('should construct npm command with parameters using double-dash separator', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'test',
        command: 'mocha',
        projectPath: '',
      };

      const command = (executor as any).constructCommand(script, '--grep "specific test"');
      expect(command).to.equal('npm run test -- --grep "specific test"');
    });

    it('should not add double-dash for empty parameters', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'lint',
        command: 'eslint',
        projectPath: '',
      };

      const command = (executor as any).constructCommand(script, '');
      expect(command).to.equal('npm run lint');
    });

    it('should not add double-dash for whitespace-only parameters', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'lint',
        command: 'eslint',
        projectPath: '',
      };

      const command = (executor as any).constructCommand(script, '   ');
      expect(command).to.equal('npm run lint');
    });

    it('should use command directly for custom scripts without parameters', () => {
      const script: ScriptItem = {
        type: 'custom-script',
        label: 'deploy',
        command: 'ssh user@server deploy.sh',
        projectPath: '',
      };

      const command = (executor as any).constructCommand(script);
      expect(command).to.equal('ssh user@server deploy.sh');
    });

    it('should append parameters to custom script command', () => {
      const script: ScriptItem = {
        type: 'custom-script',
        label: 'deploy',
        command: 'ssh user@server deploy.sh',
        projectPath: '',
      };

      const command = (executor as any).constructCommand(script, '--env production');
      expect(command).to.equal('ssh user@server deploy.sh --env production');
    });
  });

  describe('Execution State Tracking', () => {
    it('should return false for non-executing script', () => {
      const scriptId = ':npm:build';
      expect(executor.isExecuting(scriptId)).to.be.false;
    });

    it('should track executing scripts', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const scriptId = generateScriptId(script);

      // Initially not executing
      expect(executor.isExecuting(scriptId)).to.be.false;

      // After adding to active executions, should be executing
      const mockExecution = {} as any;
      (executor as any).activeExecutions.set(scriptId, {
        execution: mockExecution,
        script,
        startTime: Date.now(),
      });

      expect(executor.isExecuting(scriptId)).to.be.true;
    });
  });

  describe('Most Recent Script', () => {
    it('should return null when no script has been executed', () => {
      expect(executor.getMostRecentScript()).to.be.null;
    });

    it('should store most recent script after execution tracking', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'test',
        command: 'mocha',
        projectPath: '',
      };

      // Simulate storing the most recent script
      (executor as any).mostRecentScript = script;

      const recent = executor.getMostRecentScript();
      expect(recent).to.equal(script);
      expect(recent?.label).to.equal('test');
    });

    it('should update most recent script on subsequent executions', () => {
      const script1: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const script2: ScriptItem = {
        type: 'npm-script',
        label: 'test',
        command: 'mocha',
        projectPath: '',
      };

      (executor as any).mostRecentScript = script1;
      expect(executor.getMostRecentScript()?.label).to.equal('build');

      (executor as any).mostRecentScript = script2;
      expect(executor.getMostRecentScript()?.label).to.equal('test');
    });
  });

  describe('Terminate', () => {
    it('should remove script from active executions on terminate', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const scriptId = generateScriptId(script);
      const mockExecution = { terminate: sinon.stub() } as any;

      (executor as any).activeExecutions.set(scriptId, {
        execution: mockExecution,
        script,
        startTime: Date.now(),
      });

      expect(executor.isExecuting(scriptId)).to.be.true;

      executor.terminate(scriptId);

      expect(executor.isExecuting(scriptId)).to.be.false;
      expect(mockExecution.terminate.calledOnce).to.be.true;
    });

    it('should dispose status bar item on terminate - Requirement 7.8', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const scriptId = generateScriptId(script);
      const mockExecution = { terminate: sinon.stub() } as any;
      const mockStatusBarItem = { dispose: sinon.stub() } as any;

      (executor as any).activeExecutions.set(scriptId, {
        execution: mockExecution,
        script,
        startTime: Date.now(),
        statusBarItem: mockStatusBarItem,
      });

      executor.terminate(scriptId);

      expect(mockStatusBarItem.dispose.calledOnce).to.be.true;
      expect(mockExecution.terminate.calledOnce).to.be.true;
    });

    it('should handle terminating script without status bar item', () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const scriptId = generateScriptId(script);
      const mockExecution = { terminate: sinon.stub() } as any;

      (executor as any).activeExecutions.set(scriptId, {
        execution: mockExecution,
        script,
        startTime: Date.now(),
        statusBarItem: undefined,
      });

      // Should not throw
      expect(() => {
        executor.terminate(scriptId);
      }).to.not.throw();

      expect(mockExecution.terminate.calledOnce).to.be.true;
    });

    it('should handle terminating non-existent script gracefully', () => {
      const scriptId = ':npm:nonexistent';

      // Should not throw
      expect(() => {
        executor.terminate(scriptId);
      }).to.not.throw();
    });
  });

  describe('Task Creation and Command Execution', () => {
    let mockStatusBarItem: any;
    let createStatusBarItemStub: sinon.SinonStub;

    const npmScript = (label: string, projectPath = ''): ScriptItem => ({
      type: 'npm-script',
      label,
      command: 'some-command',
      projectPath,
    });
    const started = (executeTask: sinon.SinonStub, call = 0) => {
      const task = executeTask.getCall(call).args[0] as vscode.Task;
      return { task, shell: task.execution as vscode.ShellExecution };
    };
    const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

    beforeEach(() => {
      skipNpmCheck(executor);
      mockStatusBarItem = { show: sandbox.stub(), dispose: sandbox.stub(), text: '', tooltip: '' };
      createStatusBarItemStub = sandbox
        .stub(vscode.window, 'createStatusBarItem')
        .returns(mockStatusBarItem);
      sandbox
        .stub(vscode.workspace, 'workspaceFolders')
        .value([{ uri: vscode.Uri.file('/workspace'), name: 'workspace', index: 0 }]);
    });

    it('should run an npm script in its project folder - Requirement 2.1, 2.2, 2.3, 2.8', async () => {
      const { executeTask } = fakeTasks(sandbox, [0]);
      await executor.execute(npmScript('build', 'project-a'));

      const { task, shell } = started(executeTask);
      expect(task.name).to.equal('build');
      expect(task.source).to.equal('Comander');
      expect(shell.commandLine).to.equal('npm run build');
      expect(shell.options?.cwd).to.equal('/workspace/project-a');
      expect(task.presentationOptions.reveal).to.equal(vscode.TaskRevealKind.Always);
      expect(task.presentationOptions.panel).to.equal(vscode.TaskPanelKind.Dedicated);
    });

    it('should use workspace root when projectPath is empty - Requirement 2.1', async () => {
      const { executeTask } = fakeTasks(sandbox, [0]);
      await executor.execute(npmScript('test'));
      expect(started(executeTask).shell.options?.cwd).to.equal('/workspace');
    });

    it('should pass parameters to the command - Requirement 2.2, 3.2, 3.3', async () => {
      const { executeTask } = fakeTasks(sandbox, [0]);
      await executor.execute(npmScript('test'), '--grep "integration"');
      expect(started(executeTask).shell.commandLine).to.equal('npm run test -- --grep "integration"');
    });

    it('should show a status bar item only while running - Requirement 7.8', async () => {
      fakeTasks(sandbox, [0], 40);
      const running = executor.execute(npmScript('build'));
      await tick();

      expect(createStatusBarItemStub.firstCall.args).to.deep.equal([vscode.StatusBarAlignment.Left, 100]);
      expect(mockStatusBarItem.text).to.equal('$(sync~spin) Running: build');
      expect(mockStatusBarItem.tooltip).to.equal('Executing script: build');
      expect(mockStatusBarItem.show.calledOnce).to.be.true;
      expect(mockStatusBarItem.dispose.called).to.be.false;

      await running;
      expect(mockStatusBarItem.dispose.calledOnce).to.be.true;
    });

    it('should track different scripts running at the same time - Requirement 2.8', async () => {
      const { executeTask } = fakeTasks(sandbox);
      const [build, test] = [npmScript('build'), npmScript('test')];
      executor.execute(build);
      executor.execute(test);
      await tick();

      expect(executeTask.calledTwice).to.be.true;
      expect(executor.isExecuting(generateScriptId(build))).to.be.true;
      expect(executor.isExecuting(generateScriptId(test))).to.be.true;
    });

    it('should only finish the script whose task ended', async () => {
      fakeTasks(sandbox, [0]); // the second task keeps running
      const [build, test] = [npmScript('build'), npmScript('test')];
      const first = executor.execute(build);
      executor.execute(test);
      await first;

      expect(executor.isExecuting(generateScriptId(build))).to.be.false;
      expect(executor.isExecuting(generateScriptId(test))).to.be.true;
    });

    it('should throw error when script is already executing - Requirement 2.5', async () => {
      fakeTasks(sandbox);
      executor.execute(npmScript('build'));
      try {
        await executor.execute(npmScript('build'));
      } catch (error: any) {
        expect(error.message).to.include('already executing');
        return;
      }
      expect.fail('Should have thrown an error');
    });

    it('should clean up when the task cannot start - Requirement 2.7', async () => {
      const { executeTask } = fakeTasks(sandbox);
      executeTask.rejects(new Error('Task could not start'));
      const script = npmScript('build');
      try {
        await executor.execute(script);
      } catch (error: any) {
        expect(error.message).to.include('Task could not start');
        expect(executor.isExecuting(generateScriptId(script))).to.be.false;
        expect(mockStatusBarItem.dispose.calledOnce).to.be.true;
        return;
      }
      expect.fail('Should have thrown an error');
    });

    it('should handle missing workspace folders', async () => {
      sandbox.stub(vscode.workspace, 'workspaceFolders').value(undefined);
      const { executeTask } = fakeTasks(sandbox, [0]);
      await executor.execute(npmScript('build', 'project-a'));
      expect(started(executeTask).task.scope).to.equal(vscode.TaskScope.Global);
      expect(started(executeTask).shell.options?.cwd).to.equal(os.homedir());
    });
  });

  describe('npm Availability Check', () => {
    let createTerminalStub: sinon.SinonStub;
    let mockTerminal: any;
    let onDidCloseTerminalStub: sinon.SinonStub;
    let executeTask: sinon.SinonStub;

    beforeEach(() => {
      mockTerminal = {
        show: sandbox.stub(),
        sendText: sandbox.stub(),
        dispose: sandbox.stub(),
        exitStatus: undefined,
      };

      createTerminalStub = sandbox.stub(vscode.window, 'createTerminal').returns(mockTerminal);
      onDidCloseTerminalStub = sandbox.stub(vscode.window, 'onDidCloseTerminal');
      executeTask = fakeTasks(sandbox).executeTask;
    });

    it('should check npm availability before first execution - Requirement 2.7', async () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const mockWorkspaceFolder = {
        uri: { fsPath: '/workspace' },
        name: 'workspace',
        index: 0,
      };
      sandbox.stub(vscode.workspace, 'workspaceFolders').value([mockWorkspaceFolder]);

      let npmCheckTerminalCreated = false;

      createTerminalStub.callsFake((config: any) => {
        if (config.name === 'npm-check') {
          npmCheckTerminalCreated = true;
          const checkTerminal = {
            ...mockTerminal,
            sendText: sandbox.stub().callsFake(() => {
              // Simulate npm check success
              setTimeout(() => {
                (checkTerminal as any).exitStatus = { code: 0 };
                // Trigger the onDidCloseTerminal callback
                const callback = onDidCloseTerminalStub.firstCall.args[0];
                callback(checkTerminal);
              }, 5);
            }),
          };
          return checkTerminal;
        }
        return mockTerminal;
      });

      onDidCloseTerminalStub.callsFake((callback) => {
        return { dispose: () => {} };
      });

      const executePromise = executor.execute(script);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Verify npm check terminal was created first
      expect(npmCheckTerminalCreated).to.be.true;
      expect(executeTask.calledOnce).to.be.true;

      // Verify npm check was performed
      expect(createTerminalStub.calledOnce).to.be.true;
    });

    it('should throw error when npm is not available - Requirement 2.7', async () => {
      const script: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const mockWorkspaceFolder = {
        uri: { fsPath: '/workspace' },
        name: 'workspace',
        index: 0,
      };
      sandbox.stub(vscode.workspace, 'workspaceFolders').value([mockWorkspaceFolder]);

      createTerminalStub.callsFake((config: any) => {
        if (config.name === 'npm-check') {
          const checkTerminal = {
            ...mockTerminal,
            sendText: sandbox.stub().callsFake(() => {
              // Simulate npm check failure
              setTimeout(() => {
                (checkTerminal as any).exitStatus = { code: 1 };
                const callback = onDidCloseTerminalStub.firstCall.args[0];
                callback(checkTerminal);
              }, 5);
            }),
          };
          return checkTerminal;
        }
        return mockTerminal;
      });

      onDidCloseTerminalStub.callsFake((callback) => {
        return { dispose: () => {} };
      });

      try {
        await executor.execute(script);
        await new Promise(resolve => setTimeout(resolve, 100));
        expect.fail('Should have thrown an error');
      } catch (error: any) {
        expect(error.message).to.include('npm is not available');
      }
    });

    it('should only check npm availability once - Requirement 2.7', async () => {
      const script1: ScriptItem = {
        type: 'npm-script',
        label: 'build',
        command: 'tsc',
        projectPath: '',
      };

      const script2: ScriptItem = {
        type: 'npm-script',
        label: 'test',
        command: 'mocha',
        projectPath: '',
      };

      const mockWorkspaceFolder = {
        uri: { fsPath: '/workspace' },
        name: 'workspace',
        index: 0,
      };
      sandbox.stub(vscode.workspace, 'workspaceFolders').value([mockWorkspaceFolder]);

      let npmCheckCount = 0;

      createTerminalStub.callsFake((config: any) => {
        if (config.name === 'npm-check') {
          npmCheckCount++;
          const checkTerminal = {
            ...mockTerminal,
            sendText: sandbox.stub().callsFake(() => {
              setTimeout(() => {
                (checkTerminal as any).exitStatus = { code: 0 };
                const callback = onDidCloseTerminalStub.firstCall.args[0];
                callback(checkTerminal);
              }, 5);
            }),
          };
          return checkTerminal;
        }
        return mockTerminal;
      });

      onDidCloseTerminalStub.callsFake((callback) => {
        return { dispose: () => {} };
      });

      // Execute first script
      const executePromise1 = executor.execute(script1);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Execute second script
      const executePromise2 = executor.execute(script2);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Verify npm was only checked once
      expect(npmCheckCount).to.equal(1);
    });
  });
});
