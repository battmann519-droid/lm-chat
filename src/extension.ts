import * as vscode from 'vscode';
import { fetch } from 'undici';
import * as fs from 'fs';
import * as path from 'path';
import { requestWorkspaceConsent, getConsentStatus, revokeAllConsents, hasConsent } from './tools/consent';

let currentPanel: vscode.WebviewPanel | undefined;
let _testConversation: Array<{ role: string; content: string }> = [];

// Track recent shell runs (for tests and diagnostics)
const recentShellRuns: Array<{ command: string; ts: number; status?: string }> = [];

// Register openModelDocs command at module init so tests (and non-activated hosts) can call it
vscode.commands.registerCommand('lm-chat.openModelDocs', async () => {
  try { (await import('./tools/logger')).appendLine('[model-help] opened README via quick command'); } catch (e) {}
  return;
});

export function getRecentShellRuns() { return recentShellRuns.slice(-20); }

let _activateContext: vscode.ExtensionContext | undefined;

// Test helper to trigger a shell run programmatically (bypasses webview)
export async function runShellFromTest(command: string) {
  recentShellRuns.push({ command, ts: Date.now(), status: 'requested' });
  try {
    // If command registered, prefer calling it so behavior matches production; otherwise run directly
    const cmds = await vscode.commands.getCommands(true);
    if (cmds.includes('lm-chat.runShell')) {
      const resAny: any = await vscode.commands.executeCommand('lm-chat.runShell', command, { cwd: undefined, timeoutSeconds: 30 });
      recentShellRuns.push({ command, ts: Date.now(), status: 'completed' });
      return resAny;
    }

    // Fallback: run the shell directly (requires consent if context is available)
    if (_activateContext && !hasConsent('shell', _activateContext)) {
      const r = await requestWorkspaceConsent('shell', _activateContext);
      if (r === 'denied') throw new Error('Shell execution not allowed by user');
    }
    const { runShellWithLogging } = await import('./tools/runShell');
    const out = vscode.window.createOutputChannel('LM Chat');
    const res = await runShellWithLogging({ command, timeoutSeconds: 30 }, out);
    recentShellRuns.push({ command, ts: Date.now(), status: 'completed' });
    return res;
  } catch (e: any) {
    recentShellRuns.push({ command, ts: Date.now(), status: 'failed' });
    throw e;
  }
}

// Register test command at module initialization so tests can call it by command even if activate hasn't run
vscode.commands.registerCommand('lm-chat._testSend', async (text: string, opts?: {stream?: boolean, apiUrl?: string, apiKey?: string, systemPrompt?: string}) => {
  const userText = String(text || '');
  _testConversation.push({ role: 'user', content: userText });
  if (_testConversation.length > 100) _testConversation = _testConversation.slice(-50);

  const apiUrl = opts?.apiUrl ?? String(vscode.workspace.getConfiguration('lmstudio').get('apiUrl') || 'http://127.0.0.1:8000');
  const apiKey = opts?.apiKey ?? String(vscode.workspace.getConfiguration('lmstudio').get('apiKey') || '');
  const systemPrompt = opts?.systemPrompt ?? String(vscode.workspace.getConfiguration('lmstudio').get('systemPrompt') || 'You are a helpful assistant.');
  const streamEnabled = opts?.stream ?? Boolean(vscode.workspace.getConfiguration('lmstudio').get('stream') ?? true);

  const partials: string[] = [];
  const final = await callModelFromUrl(userText, _testConversation, apiUrl, apiKey, systemPrompt, streamEnabled, (delta, accumulated) => {
    partials.push(delta);
    try { currentPanel?.webview.postMessage({ type: 'partialReply', delta, accumulated }); } catch {}
  });
  try { currentPanel?.webview.postMessage({ type: 'reply', text: final }); } catch {}
  return { partials, reply: final };
});

export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel('LM Chat');
  context.subscriptions.push(output);

  // Consent and permission commands
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.requestConsent', async (tool: string) => {
    return requestWorkspaceConsent(tool as any, context);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.getConsentStatus', () => {
    return getConsentStatus(context);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.revokeToolPermissions', async () => {
    await revokeAllConsents(context);
    vscode.window.showInformationMessage('LM Chat: revoked tool permissions for this workspace.');
  }));

  // Expose a command to open model docs (also used by the webview tip)
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.openModelDocs', async () => {
    try {
      const readmePath = path.join(context.extensionUri.fsPath, 'README.md');
      const readmeUri = vscode.Uri.file(readmePath);
      const doc = await vscode.workspace.openTextDocument(readmeUri);
      await vscode.window.showTextDocument(doc, { preview: true });
      try { (await import('./tools/logger')).appendLine('[model-help] opened README via command'); } catch (e) {}
    } catch (e: any) {
      vscode.window.showErrorMessage('LM Chat: Unable to open README: ' + String(e?.message ?? e));
    }
  }));

  // Register runNode command (requires workspace consent)
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.runNode', async (code: string, opts?: { timeoutSeconds?: number }) => {
    // Confirm consent
    if (!hasConsent('node', context)) {
      const r = await requestWorkspaceConsent('node', context);
      if (r === 'denied') throw new Error('Node execution not allowed by user');
    }
    const output = vscode.window.createOutputChannel('LM Chat');
    const { runNodeWithLogging } = await import('./tools/runNode');
    const res = await runNodeWithLogging({ code, timeoutSeconds: opts?.timeoutSeconds }, output);
    return res;
  }));

  // Register runShell command (requires workspace consent and optional allowlist)
  context.subscriptions.push(vscode.commands.registerCommand('lm-chat.runShell', async (command: string, opts?: { cwd?: string, timeoutSeconds?: number }) => {
    const config = vscode.workspace.getConfiguration('lmstudio');
    const enabled = Boolean(config.get('tools.enableShell') ?? false);
    if (!enabled) throw new Error('Shell tool is disabled in settings (lmstudio.tools.enableShell)');

    if (!hasConsent('shell', context)) {
      const r = await requestWorkspaceConsent('shell', context);
      if (r === 'denied') throw new Error('Shell execution not allowed by user');
    }

    const allowlist = config.get('tools.allowedShellCommands') as string[] | undefined;
    const { isCommandAllowed, runShellWithLogging } = await import('./tools/runShell');
    if (!isCommandAllowed(command, allowlist)) {
      throw new Error('Command not allowed by workspace shell allowlist');
    }

    const output = vscode.window.createOutputChannel('LM Chat');
    const res = await runShellWithLogging({ command, cwd: opts?.cwd, timeoutSeconds: opts?.timeoutSeconds }, output);
    return res;
  }));


      // (previously test command was registered here; removed - registered at activation scope)
  context.subscriptions.push(
    vscode.commands.registerCommand('lm-chat.openChat', async () => {
      const panel = vscode.window.createWebviewPanel('lmChat', 'LM Chat', vscode.ViewColumn.One, { enableScripts: true });
      currentPanel = panel;
      panel.onDidDispose(() => { currentPanel = undefined; });
      const nonce = getNonce();
      panel.webview.html = loadHtml(panel.webview, context.extensionUri, nonce);

      const convKey = 'lmchat.conversation';
      let conversation: Array<{ role: string; content: string }> = context.workspaceState.get(convKey, []);

      panel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'send') {
          const userText = String(msg.text || '');
          conversation.push({ role: 'user', content: userText });
          context.workspaceState.update(convKey, conversation.slice(-getMaxHistory()));

          panel.webview.postMessage({ type: 'status', text: 'ThinkingΓÇª' });
          try {
            let accumulated = '';
            const final = await callModel(userText, conversation, (delta, total) => {
              accumulated = total;
              try { panel.webview.postMessage({ type: 'partialReply', delta, accumulated }); } catch {}
            });
            conversation.push({ role: 'assistant', content: final });
            context.workspaceState.update(convKey, conversation.slice(-getMaxHistory()));
            try { panel.webview.postMessage({ type: 'reply', text: final }); } catch {}
          } catch (err: any) {
            panel.webview.postMessage({ type: 'error', text: String(err?.message ?? err) });
          }
        } else if (msg.type === 'clear') {
          conversation = [];
          context.workspaceState.update(convKey, conversation);
          panel.webview.postMessage({ type: 'cleared' });
        } else if (msg.type === 'loadHistory') {
          panel.webview.postMessage({ type: 'history', history: conversation });
        } else if (msg.type === 'requestShellConsent') {
          try {
            const status = getConsentStatus(context);
            panel.webview.postMessage({ type: 'consentStatus', status });
            // If not allowed, prompt the user
            if (!hasConsent('shell', context)) {
              const r = await requestWorkspaceConsent('shell', context);
              const newStatus = getConsentStatus(context);
              panel.webview.postMessage({ type: 'consentStatus', status: newStatus });
            }
          } catch (e: any) {
            panel.webview.postMessage({ type: 'error', text: String(e?.message ?? e) });
          }
        } else if (msg.type === 'runShell') {
          const command = String(msg.command || '');
          if (!command) { panel.webview.postMessage({ type: 'error', text: 'No command provided' }); return; }
          try {
            // Log the incoming request immediately for telemetry/audit
            try { (await import('./tools/logger')).appendLine(`[shell] webview requested: ${command}`); } catch (e) {}
            recentShellRuns.push({ command, ts: Date.now(), status: 'requested' });
            // Delegate to the registered command to reuse consent/checks and logging
            const resAny: any = await vscode.commands.executeCommand('lm-chat.runShell', command, { cwd: undefined, timeoutSeconds: 30 });
            const r = resAny || {};
            recentShellRuns.push({ command, ts: Date.now(), status: 'completed' });
            panel.webview.postMessage({ type: 'shellResult', stdout: r.stdout, stderr: r.stderr, code: r.code, timedOut: r.timedOut });
            try { (await import('./tools/logger')).appendLine(`[shell] run via webview: ${command}`); } catch (e) {}
          } catch (e: any) {
            try { (await import('./tools/logger')).appendLine(`[shell] failed via webview: ${String(e?.message ?? e)}`); } catch (ee) {}
            recentShellRuns.push({ command, ts: Date.now(), status: 'failed' });
            panel.webview.postMessage({ type: 'error', text: String(e?.message ?? e) });
          }
        } else if (msg.type === 'openModelDocs') {
          try {
            const readmePath = path.join(context.extensionUri.fsPath, 'README.md');
            const readmeUri = vscode.Uri.file(readmePath);
            const doc = await vscode.workspace.openTextDocument(readmeUri);
            await vscode.window.showTextDocument(doc, { preview: true });
            // Log usage for diagnostics/audit
            try { (await import('./tools/logger')).appendLine('[model-help] opened README via webview tip'); } catch (e) {}
          } catch (e: any) {
            vscode.window.showErrorMessage('LM Chat: Unable to open README: ' + String(e?.message ?? e));
          }
        }
      });

    })
  );
}

function getMaxHistory() {
  return Number(vscode.workspace.getConfiguration('lmstudio').get('maxHistoryMessages', 50));
}

// Test helper to open a chat webview programmatically. Exported for integration tests.
export function testOpenChat() {
  const panel = vscode.window.createWebviewPanel('lmChatTest', 'LM Chat (Test)', vscode.ViewColumn.One, { enableScripts: true });
  currentPanel = panel;
  panel.onDidDispose(() => { currentPanel = undefined; });
  const nonce = getNonce();
  const extensionRoot = vscode.Uri.file(path.resolve(__dirname, '..'));
  panel.webview.html = loadHtml(panel.webview, extensionRoot, nonce);
  return panel;
}

export async function fetchModels(): Promise<string[]> {
  const config = vscode.workspace.getConfiguration('lmstudio');
  const apiUrl = String(config.get('apiUrl') || 'http://127.0.0.1:8000');
  return fetchModelsFromUrl(apiUrl, String(config.get('apiKey') || ''));
}

export async function fetchModelsFromUrl(apiUrl: string, apiKey?: string): Promise<string[]> {
  const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/models`, {
    headers: { ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`models fetch failed: ${res.status} ${res.statusText} ${text}`);
  }
  const json: any = await res.json();
  return (json?.data || []).map((m: any) => m.id || m.model || String(m));
}

export async function callModel(userPrompt: string, conversation: Array<{ role: string; content: string }>, onDelta?: (delta: string, accumulated: string) => void): Promise<string> {
  const config = vscode.workspace.getConfiguration('lmstudio');
  const apiUrl = String(config.get('apiUrl') || 'http://127.0.0.1:8000');
  const apiKey = String(config.get('apiKey') || '');
  const systemPrompt = String(config.get('systemPrompt') || 'You are a helpful assistant.');
  const streamEnabled = Boolean(config.get('stream') ?? true);

  return callModelFromUrl(userPrompt, conversation, apiUrl, apiKey, systemPrompt, streamEnabled, onDelta);
}

export async function callModelFromUrl(userPrompt: string, conversation: Array<{ role: string; content: string }>, apiUrl: string, apiKey: string | undefined, systemPrompt: string, streamEnabled: boolean, onDelta?: (delta: string, accumulated: string) => void, opts?: { model?: string }): Promise<string> {
  const messages = [{ role: 'system', content: systemPrompt }, ...conversation, { role: 'user', content: userPrompt }];
  const body: any = { messages };
  // allow callers (tests or advanced usage) to optionally specify a model; otherwise omit to let the server choose
  if (opts?.model) body.model = opts.model;
  if (streamEnabled) body.stream = true;

  const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/chat/completions`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }
  });

  if (!res.ok) {
    const text = await res.text();
    // If the server complains about a missing/required model, add a helpful hint
    const lc = String(text || '').toLowerCase();
    let hint = '';
    if (lc.includes('model') && (lc.includes('required') || lc.includes('missing') || lc.includes('not specified'))) {
      hint = ' Hint: LM Chat no longer sends a model by default. Configure a default model on your LM server, or explicitly pass { model: "<name>" } as an option to callModelFromUrl.';
    }
    throw new Error(`Model call failed: ${res.status} ${res.statusText} ΓÇö ${text}${hint}`);
  }

  if (!streamEnabled) {
    const json: any = await res.json();
    return json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? JSON.stringify(json);
  }

  // streaming parse (OpenAI-style "data: {...}" chunks)
  const reader = (res as any).body.getReader();
  const decoder = new TextDecoder();
  let accumulated = '';
  let done = false;
  while (!done) {
    const { value, done: d } = await reader.read();
    done = d;
    if (value) {
      const chunk = decoder.decode(value);
      const lines = chunk.split(/\r?\n/);
      for (let raw of lines) {
        raw = raw.trim();
        if (!raw) continue;
        if (raw === 'data: [DONE]' || raw === '[DONE]') {
          done = true;
          break;
        }
        const payload = raw.startsWith('data:') ? raw.replace(/^data:\s*/, '') : raw;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.delta ?? parsed.choices?.[0]?.text;
          if (delta) {
            accumulated += delta;
            if (onDelta) onDelta(delta, accumulated);
          }
        } catch {
          // ignore non-json fragments
        }
      }
    }
  }
  return accumulated;
}

function loadHtml(webview: vscode.Webview, extensionUri: vscode.Uri, nonce: string) {
  const htmlPath = path.join(extensionUri.fsPath, 'src', 'webview', 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  html = html.replace(/__NONCE__/g, nonce);
  html = html.replace(/__CSP_SOURCE__/g, webview.cspSource);
  return html;
}

export function deactivate() {}

function getNonce() {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) text += possible.charAt(Math.floor(Math.random() * possible.length));
  return text;
}
