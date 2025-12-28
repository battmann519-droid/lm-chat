import * as assert from 'assert';
import * as vscode from 'vscode';

suite('RunNode Tests', () => {
  test('simple node snippet executes and returns stdout', async () => {
    // ensure auto-consent for tests
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';

    // Call the runNode module directly to avoid requiring extension registration
    const runNodeModule = require('../../../dist/tools/runNode');
    const res: any = await runNodeModule.runNodeSnippet({ code: "console.log('ok-from-node')", timeoutSeconds: 5 });
    assert.ok(res, 'No result');
    assert.ok(typeof res.stdout === 'string' && res.stdout.includes('ok-from-node'));
    assert.equal(res.timedOut, false);
  });

  test('node snippet times out', async () => {
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';
    const runNodeModule = require('../../../dist/tools/runNode');
    const res: any = await runNodeModule.runNodeSnippet({ code: "setTimeout(()=>console.log('done'), 5000)", timeoutSeconds: 1 });
    assert.ok(res, 'No result');
    assert.equal(res.timedOut, true);
  });
});
