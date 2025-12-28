import * as assert from 'assert';
import * as vscode from 'vscode';

suite('UI Test Suite', () => {
  test('open chat and send message via test helper (streaming)', async () => {
    // Use compiled extension helper to open a webview panel for testing
    const extModule = require('../../../dist/extension');
    extModule.testOpenChat();

    // Use the test helper to send a prompt and collect partials
    const apiUrl = process.env.LMSTUDIO_API_URL || 'http://127.0.0.1:12345';
    const result: any = await vscode.commands.executeCommand('lm-chat._testSend', 'UI test ping', { stream: true, apiUrl });
    assert.ok(result, 'No result returned from _testSend');
    assert.ok(Array.isArray(result.partials), 'partials missing');
    assert.ok(result.partials.length > 0, 'no partials received');
    assert.ok(typeof result.reply === 'string' && result.reply.length > 0, 'empty reply');
  });

  test('open chat and send message via test helper (no streaming)', async () => {
    const extModule = require('../../../dist/extension');
    extModule.testOpenChat();

    const apiUrl = process.env.LMSTUDIO_API_URL || 'http://127.0.0.1:12345';
    const result: any = await vscode.commands.executeCommand('lm-chat._testSend', 'UI test ping non-stream', { stream: false, apiUrl });
    assert.ok(result, 'No result returned from _testSend');
    assert.ok(Array.isArray(result.partials), 'partials missing');
    // no partials expected for non-stream
    assert.ok(result.partials.length === 0);
    assert.ok(typeof result.reply === 'string' && result.reply.length > 0, 'empty reply');
  });
});
