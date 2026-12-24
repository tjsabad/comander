/**
 * Runs real commands through VS Code, with nothing faked.
 * Guards against runs that stay "running" after the command has finished.
 */

import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { ScriptExecutor } from '../../scriptExecutor';
import { BulkExecutor } from '../../bulkExecutor';
import { ScriptItem } from '../../types';
import { generateScriptId } from '../../utils';

describe('Running real commands', function () {
  this.timeout(30000);

  let dir: string;
  let log: string;
  let executor: ScriptExecutor;

  const command = (label: string, exitCode = 0): ScriptItem => ({
    type: 'custom-script',
    label,
    command: `echo ${label}>> "${log}" && exit ${exitCode}`,
    projectPath: '',
  });
  const ran = () =>
    fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split(/\s+/) : [];

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comander-'));
    log = path.join(dir, 'log.txt');
    executor = new ScriptExecutor();
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('finishes when the command ends, without closing the terminal', async () => {
    const script = command('one');
    const result = await executor.execute(script);

    expect(result.success).to.be.true;
    expect(ran()).to.deep.equal(['one']);
    expect(executor.isExecuting(generateScriptId(script))).to.be.false;
  });

  it('can run the same script several times in a row', async () => {
    for (let i = 0; i < 4; i++) {
      // A late end event from the previous run must not count against this one
      expect((await executor.execute(command('again'))).exitCode).to.equal(0);
    }
    expect(ran()).to.deep.equal(['again', 'again', 'again', 'again']);
  });

  it('reports the exit code of a failing command', async () => {
    const result = await executor.execute(command('bad', 3));
    expect(result.success).to.be.false;
    expect(result.exitCode).to.equal(3);
  });

  it('counts a stopped command as failed', async () => {
    const script: ScriptItem = {
      ...command('slow'),
      command: 'node -e "setTimeout(() => {}, 20000)"',
    };
    const running = executor.execute(script);
    setTimeout(() => executor.terminate(generateScriptId(script)), 2500);
    expect((await running).success).to.be.false;
  });

  it('fails instead of waiting when the project folder is missing', async function () {
    if (!vscode.workspace.workspaceFolders) {
      this.skip(); // needs a folder open
    }
    const script = { ...command('lost'), projectPath: 'no-such-folder' };
    expect((await executor.execute(script)).success).to.be.false;
  });

  it('runs a bulk sequence one after another', async () => {
    const bulk = new BulkExecutor(executor, {} as any);
    const scripts = [command('first'), command('second'), command('third')];
    const result = await bulk.executeBulk(scripts, [2, 0, 1]);

    expect(result.successfulScripts).to.equal(3);
    expect(ran()).to.deep.equal(['third', 'first', 'second']);
  });

  it('stops a bulk sequence at the first failure', async () => {
    const bulk = new BulkExecutor(executor, {} as any);
    const scripts = [command('ok'), command('broken', 2), command('never')];
    const result = await bulk.executeBulk(scripts, [0, 1, 2]);

    expect(result.failedScript).to.deep.equal({ name: 'broken', exitCode: 2, index: 1 });
    expect(ran()).to.deep.equal(['ok', 'broken']);
  });
});
