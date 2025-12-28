import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
  test('fetchModels via extension export returns list', async () => {
    // call helper that doesn't depend on configuration registration
    const extModule = require('../../../dist/extension');
    const apiUrl = process.env.LMSTUDIO_API_URL || 'http://127.0.0.1:12345';
    const models = await extModule.fetchModelsFromUrl(apiUrl);
    assert.ok(Array.isArray(models) && models.length > 0, 'Models list empty');
  });

  test('callModel returns a string reply', async () => {
    const extModule = require('../../../dist/extension');
    const apiUrl = process.env.LMSTUDIO_API_URL || 'http://127.0.0.1:12345';
    const reply = await extModule.callModelFromUrl('Integration test ping', [], apiUrl, undefined, 'You are a helpful assistant.', false, undefined, { model: 'deepseek-coder-7b-instruct-v1.5' });
    assert.ok(typeof reply === 'string' && reply.length > 0, 'Empty reply');
  });
});
