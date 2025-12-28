import * as vscode from 'vscode';

export type ToolKey = 'shell' | 'node' | 'runTests' | 'runScript';
const STATE_KEY = 'lmchat.permissions';
let sessionConsents: Record<string, boolean> = {};

export function hasWorkspaceConsent(tool: ToolKey, context: vscode.ExtensionContext) {
  const all = context.workspaceState.get<Record<string, any>>(STATE_KEY, {});
  const rec = all?.[tool];
  if (!rec) return false;
  if (rec.expires && Date.now() > rec.expires) return false;
  return !!rec.allowed;
}

export function hasSessionConsent(tool: ToolKey) {
  return !!sessionConsents[tool];
}

export function hasConsent(tool: ToolKey, context: vscode.ExtensionContext) {
  return hasWorkspaceConsent(tool, context) || hasSessionConsent(tool);
}

export async function requestWorkspaceConsent(tool: ToolKey, context: vscode.ExtensionContext): Promise<'allowed' | 'session' | 'denied'> {
  // For tests we can auto-allow via env var
  if (process.env.LMCHAT_TEST_AUTOCONSENT === '1') {
    await setWorkspaceConsent(tool, context, true);
    return 'allowed';
  }

  const config = vscode.workspace.getConfiguration('lmstudio');
  const days = Number(config.get('tools.confirmationTimeoutDays', 365));

  const res = await vscode.window.showInformationMessage(
    `This workspace is requesting permission to run '${tool}' operations. Allow for this workspace?`,
    { modal: true },
    'Allow for workspace', 'Allow for session', 'Open Settings', 'Deny'
  );

  if (res === 'Allow for workspace') {
    await setWorkspaceConsent(tool, context, true, days);
    return 'allowed';
  } else if (res === 'Allow for session') {
    sessionConsents[tool] = true;
    return 'session';
  } else if (res === 'Open Settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'lmstudio.tools');
    return 'denied';
  }
  return 'denied';
}

export async function setWorkspaceConsent(tool: ToolKey, context: vscode.ExtensionContext, allowed: boolean, days = 365) {
  const all = context.workspaceState.get<Record<string, any>>(STATE_KEY, {});
  const expires = allowed ? Date.now() + days * 24 * 3600 * 1000 : undefined;
  all[tool] = { allowed, expires };
  await context.workspaceState.update(STATE_KEY, all);
}

export async function revokeAllConsents(context: vscode.ExtensionContext) {
  sessionConsents = {};
  await context.workspaceState.update(STATE_KEY, {});
}

export function getConsentStatus(context: vscode.ExtensionContext) {
  const all = context.workspaceState.get<Record<string, any>>(STATE_KEY, {});
  return all;
}
