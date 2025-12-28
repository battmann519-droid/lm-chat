import * as assert from 'assert';
import * as vscode from 'vscode';

suite('RunShell Tests', () => {
  test('simple echo executes and returns stdout', async () => {
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';
    const shell = require('../../../dist/tools/runShell');
    const res: any = await shell.runShellCommand({ command: "echo ok-from-shell", timeoutSeconds: 5 });
    assert.ok(res, 'No result');
    // On Windows echo includes CRLF, so normalize
    assert.ok(typeof res.stdout === 'string' && res.stdout.toLowerCase().includes('ok-from-shell'));
    assert.equal(res.timedOut, false);
  });

  test('shell command times out', async () => {
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';
    const shell = require('../../../dist/tools/runShell');
    // Use a platform-specific long-running command that's easier to kill
    const longCmd = process.platform === 'win32' ? "ping -n 6 127.0.0.1 > nul" : "sleep 5";
    const res: any = await shell.runShellCommand({ command: longCmd, timeoutSeconds: 1 });
    assert.ok(res, 'No result');
    assert.equal(res.timedOut, true);
  });

  test('allowlist blocks disallowed commands', async () => {
    const shell = require('../../../dist/tools/runShell');
    const allowed = ['echo *', 'ls', 'dir'];
    const ok = shell.isCommandAllowed('echo hello', allowed);
    const bad = shell.isCommandAllowed('rm -rf /', allowed);
    assert.ok(ok && !bad, 'Allowlist did not behave as expected');
  });
});
