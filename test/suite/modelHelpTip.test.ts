import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Model Help Tip telemetry', () => {
  test('openModelDocs command logs usage to logger', async () => {
    const logger = require('../../../dist/tools/logger');
    // call the command that opens the README and logs the event (module-level registration ensures it's available in tests)
    await vscode.commands.executeCommand('lm-chat.openModelDocs');
    const lines = logger.getRecentLines(10);
    const found = lines.some((l: string) => l.includes('[model-help] opened README'));
    assert.ok(found, 'Expected logger to contain model-help entry');
  });
});
