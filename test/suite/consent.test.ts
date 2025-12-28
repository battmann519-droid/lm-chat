import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Consent Tests', () => {
  test('auto consent via test env and revoke', async () => {
    // Set env variable so requestWorkspaceConsent auto-approves
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';

    // Use the consent module directly with a fake workspaceState so we don't need extension activation
    process.env.LMCHAT_TEST_AUTOCONSENT = '1';
    const consent = require('../../../dist/tools/consent');
    const store: any = {};
    const fakeContext: any = { workspaceState: { get: (k: string, def: any) => store[k] ?? def, update: async (k: string, v: any) => { store[k] = v; } } };

    const res: any = await consent.requestWorkspaceConsent('shell', fakeContext);
    assert.equal(res, 'allowed');

    const status: any = consent.getConsentStatus(fakeContext);
    assert.ok(status && status.shell && status.shell.allowed, 'Workspace consent not recorded');

    await consent.revokeAllConsents(fakeContext);
    const status2: any = consent.getConsentStatus(fakeContext);
    assert.ok(!status2 || Object.keys(status2).length === 0, 'Revoke did not clear permissions');
  });
});
