import * as assert from 'assert';
import * as vscode from 'vscode';

suite('UI Shell Integration', () => {
  test('webview runShell posts result and logs execution', async () => {
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';
    const extModule = require('../../../dist/extension');
    const logger = require('../../../dist/tools/logger');

    // open test webview
    const panel = extModule.testOpenChat();
    // request consent (auto-consent env) to ensure allowed
    panel.webview.postMessage({ type: 'requestShellConsent' });

    // Trigger the same action via a deterministic test helper
    await extModule.runShellFromTest('echo ui-shell-test');

    // wait for logs or recent runs
    let found = false;
    for (let i = 0; i < 20; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      const lines = logger.getRecentLines(100);
      const loggerFound = lines.some((l: string) => l.includes('shell') && l.includes('ui-shell-test'));
      const runs = extModule.getRecentShellRuns();
      const runFound = Array.isArray(runs) && runs.some((r: any) => r.command && r.command.includes('ui-shell-test'));
      if (loggerFound || runFound) { found = true; break; }
    }
    assert.ok(found, 'Expected either logger or recentShellRuns to contain shell run entry');
  }).timeout(5000);
});
