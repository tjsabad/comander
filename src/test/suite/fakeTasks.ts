/**
 * Stand-in for the VS Code task API, for tests that shouldn't run real commands.
 * scriptExecutor.run.test.ts covers the real thing.
 */

import * as sinon from 'sinon';
import * as vscode from 'vscode';

/**
 * Each started task ends after `delay` ms with the next exit code in the list.
 * Tasks with no exit code left keep running.
 */
export function fakeTasks(
  sandbox: sinon.SinonSandbox,
  exitCodes: number[] = [],
  delay = 10
) {
  const listeners = new Set<(e: vscode.TaskProcessEndEvent) => void>();
  let started = 0;

  sandbox
    .stub(vscode.tasks, 'onDidEndTaskProcess')
    .callsFake((listener: any) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) } as any;
    });
  sandbox
    .stub(vscode.tasks, 'onDidEndTask')
    .returns({ dispose: () => {} } as any);

  const executeTask = sandbox
    .stub(vscode.tasks, 'executeTask')
    .callsFake(async (task: vscode.Task) => {
      const execution = { task, terminate: sandbox.stub() };
      const exitCode = exitCodes[started++];
      if (exitCode !== undefined) {
        setTimeout(
          () => [...listeners].forEach((l) => l({ execution, exitCode })),
          delay
        );
      }
      return execution;
    });

  return { executeTask };
}

/** Skip the npm check, which opens its own hidden terminal. */
export function skipNpmCheck(executor: unknown) {
  Object.assign(executor as object, { npmChecked: true, npmAvailable: true });
}
