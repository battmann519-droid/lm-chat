param(
  [switch]$RunInstall = $true
)

$base = Split-Path -Parent $MyInvocation.MyCommand.Definition
Set-Location $base\..

Write-Host "Creating extension files in $PWD" -ForegroundColor Cyan

# create folders
New-Item -ItemType Directory -Force -Path "src\webview" | Out-Null
New-Item -ItemType Directory -Force -Path "scripts" | Out-Null

# helper to write file
function Write-File($path, $content) {
  $dir = Split-Path -Parent $path
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $content | Out-File -FilePath $path -Encoding utf8 -Force
  Write-Host "Wrote $path"
}

# (This script is idempotent; files will be overwritten with default scaffolding if re-run.)

# package.json
Write-File "package.json" @'
{
  "name": "lm-chat",
  "displayName": "LM Chat (Local)",
  "description": "Chat UI for a local LM Studio OpenAI-compatible endpoint (streaming, model selector, timestamps)",
  "version": "0.2.0",
  "engines": { "vscode": "^1.78.0" },
  "main": "./dist/extension.js",
  "activationEvents": ["onCommand:lm-chat.openChat"],
  "scripts": {
    "vscode:prepublish": "npm run compile",
    "compile": "tsc -p .",
    "watch": "tsc -w -p ."
  },
  "dependencies": {
    "undici": "^6.0.0"
  },
  "devDependencies": {
    "@types/vscode": "^1.78.0",
    "@types/node": "^18.0.0",
    "typescript": "^4.9.5",
    "vscode-test": "^2.1.1"
  },
  "contributes": {
    "commands": [
      { "command": "lm-chat.openChat", "title": "Open LM Chat" }
    ],
    "configuration": {
      "properties": {
        "lmstudio.apiUrl": { "type": "string", "default": "http://127.0.0.1:8000"},
        "lmstudio.apiKey": { "type": "string", "default": "" },

        "lmstudio.systemPrompt": { "type": "string", "default": "You are a helpful assistant." },
        "lmstudio.stream": { "type": "boolean", "default": true },
        "lmstudio.showTimestamps": { "type": "boolean", "default": true },
        "lmstudio.maxHistoryMessages": { "type": "number", "default": 50 }
      }
    }
  }
}
'@

# tsconfig.json
Write-File "tsconfig.json" @'
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020", "DOM"],
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
'@

# src/extension.ts
Write-File "src\extension.ts" @'
import * as vscode from "vscode";
import { fetch } from "undici";
import * as fs from "fs";
import * as path from "path";

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand("lm-chat.openChat", async () => {
      const panel = vscode.window.createWebviewPanel("lmChat", "LM Chat", vscode.ViewColumn.One, { enableScripts: true });
      const nonce = getNonce();
      panel.webview.html = loadHtml(panel.webview, context.extensionUri, nonce);

      const convKey = "lmchat.conversation";
      let conversation: Array<{ role: string; content: string }> = context.workspaceState.get(convKey, []);

      panel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === "send") {
          const userText = String(msg.text || "");
          conversation.push({ role: "user", content: userText });
          context.workspaceState.update(convKey, conversation.slice(-getMaxHistory()));

          panel.webview.postMessage({ type: "status", text: "ThinkingΓÇª"});
          try {
            let accumulated = "";
            const final = await callModel(userText, conversation, (delta, total) => {
              accumulated = total;
              panel.webview.postMessage({ type: "partialReply", delta, accumulated });
            });
            conversation.push({ role: "assistant", content: final });
            context.workspaceState.update(convKey, conversation.slice(-getMaxHistory()));
            panel.webview.postMessage({ type: "reply", text: final });
          } catch (err: any) {
            panel.webview.postMessage({ type: "error", text: String(err?.message ?? err) });
          }
        } else if (msg.type === "clear") {
          conversation = [];
          context.workspaceState.update(convKey, conversation);
          panel.webview.postMessage({ type: "cleared" });
        } else if (msg.type === "loadHistory") {
          panel.webview.postMessage({ type: "history", history: conversation });
        } else if (msg.type === "refreshModels") {
          try {
            const models = await fetchModels();
            panel.webview.postMessage({ type: "models", models });
          } catch (e: any) {
            panel.webview.postMessage({ type: "error", text: "Failed to list models: " + e.message });
          }
        } else if (msg.type === "setModel") {
          const model = String(msg.model || "");
          await vscode.workspace.getConfiguration("lmstudio").update("model", model, vscode.ConfigurationTarget.Global);
          panel.webview.postMessage({ type: "info", text: `Model set to ${model}` });
        }
      });
    })
  );
}

function getMaxHistory() {
  return Number(vscode.workspace.getConfiguration("lmstudio").get("maxHistoryMessages", 50));
}

async function fetchModels(): Promise<string[]> {
  const config = vscode.workspace.getConfiguration("lmstudio");
  const apiUrl = String(config.get("apiUrl") || "http://127.0.0.1:8000");
  const apiKey = String(config.get("apiKey") || "");
  const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/models`, {
    headers: { ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`models fetch failed: ${res.status} ${res.statusText} ${text}`);
  }
  const json = await res.json();
  return (json?.data || []).map((m: any) => m.id || m.model || String(m));
}

async function callModel(userPrompt: string, conversation: Array<{ role: string; content: string }>, onDelta?: (delta: string, accumulated: string) => void): Promise<string> {
  const config = vscode.workspace.getConfiguration("lmstudio");
  const apiUrl = String(config.get("apiUrl") || "http://127.0.0.1:8000");
  const apiKey = String(config.get("apiKey") || "");
  const model = String(config.get("model") || "gpt-4o-mini");
  const systemPrompt = String(config.get("systemPrompt") || "You are a helpful assistant.");
  const streamEnabled = Boolean(config.get("stream") ?? true);

  const messages = [{ role: "system", content: systemPrompt }, ...conversation, { role: "user", content: userPrompt }];
  const body: any = { model, messages };
  if (streamEnabled) body.stream = true;

  const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/chat/completions`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Model call failed: ${res.status} ${res.statusText} ΓÇö ${text}`);
  }

  if (!streamEnabled) {
    const json = await res.json();
    return json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? JSON.stringify(json);
  }

  const reader = (res as any).body.getReader();
  const decoder = new TextDecoder();
  let accumulated = "";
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
        if (raw === "data: [DONE]" || raw === "[DONE]") {
          done = true;
          break;
        }
        const payload = raw.startsWith("data:") ? raw.replace(/^data:\s*/, "") : raw;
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
  const htmlPath = path.join(extensionUri.fsPath, "src", "webview", "index.html");
  let html = fs.readFileSync(htmlPath, "utf8");
  html = html.replace(/__NONCE__/g, nonce);
  html = html.replace(/__CSP_SOURCE__/g, webview.cspSource);
  return html;
}

export function deactivate() {}

function getNonce() {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) text += possible.charAt(Math.floor(Math.random() * possible.length));
  return text;
}
'@

# src/webview/index.html
Write-File "src\webview\index.html" @'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-__NONCE__'; style-src __CSP_SOURCE__ 'unsafe-inline'; img-src __CSP_SOURCE__ data:;">
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>LM Chat</title>
<style>
  body{font-family:var(--vscode-editor-font-family);margin:0;display:flex;flex-direction:column;height:100vh}
  #toolbar{display:flex;gap:8px;padding:8px;border-bottom:1px solid var(--vscode-editor-background)}
  #msgs{flex:1;overflow:auto;padding:10px;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground)}
  .msg{margin:6px 0;padding:8px;border-radius:6px;max-width:85%}
  .user{background:var(--vscode-input-background);align-self:flex-end}
  .assistant{background:var(--vscode-inputValidation-infoBackground);align-self:flex-start}
  .meta{font-size:0.8em;color:var(--vscode-descriptionForeground);margin-top:4px}
  #composer{display:flex;gap:8px;padding:8px;border-top:1px solid #ddd}
  textarea{flex:1;resize:none;padding:8px;font-family:inherit}
</style>
</head>
<body>
  <div id="toolbar">
    <button id="clearBtn">Clear</button>
    <div id="status" style="margin-left:auto"></div>
  </div>

  <div id="msgs"></div>

  <div id="composer">
    <textarea id="prompt" rows="2" placeholder="Type your message..."></textarea>
    <button id="sendBtn">Send</button>
  </div>

<script nonce="__NONCE__">
  const vscode = acquireVsCodeApi();
  const msgs = document.getElementById("msgs");
  const prompt = document.getElementById("prompt");
  const sendBtn = document.getElementById("sendBtn");
  const clearBtn = document.getElementById("clearBtn");
  const statusEl = document.getElementById("status");


  function timeNow() { return new Date().toLocaleTimeString(); }

  function appendMessage(role, text, meta) {
    const el = document.createElement("div");
    el.className = "msg " + (role === "user" ? "user" : "assistant");
    el.innerHTML = `<div>${escapeHtml(text)}</div>` + (meta ? `<div class="meta">${meta}</div>` : "");
    msgs.appendChild(el);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function escapeHtml(s){ return String(s).replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]); }

  sendBtn.onclick = () => {
    const text = prompt.value.trim();
    if(!text) return;
    appendMessage("user", text, timeNow());
    vscode.postMessage({ type: "send", text });
    prompt.value = "";
  };

  clearBtn.onclick = () => {
    vscode.postMessage({ type: "clear" });
  };



  window.addEventListener("message", event => {
    const msg = event.data;
    if (msg.type === "partialReply") {
      let lastPartial = document.querySelector(".msg.assistant.partial");
      if (!lastPartial) {
        const el = document.createElement("div");
        el.className = "msg assistant partial";
        el.innerHTML = `<div></div><div class="meta">${timeNow()}</div>`;
        msgs.appendChild(el);
        lastPartial = el;
      }
      lastPartial.querySelector("div").textContent = msg.accumulated;
      msgs.scrollTop = msgs.scrollHeight;
    } else if (msg.type === "reply") {
      let lastPartial = document.querySelector(".msg.assistant.partial");
      if (lastPartial) {
        lastPartial.classList.remove("partial");
        lastPartial.querySelector(".meta").textContent = timeNow();
      } else {
        appendMessage("assistant", msg.text, timeNow());
      }
      statusEl.textContent = "";
    } else if (msg.type === "status") {
      statusEl.textContent = msg.text;
    } else if (msg.type === "error") {
      appendMessage("assistant", "Error: " + msg.text, timeNow());
      statusEl.textContent = "";
    } else if (msg.type === "models") {
      modelList.innerHTML = "";
      (msg.models || []).forEach(m => {
        const opt = document.createElement("option"); opt.value = m; opt.textContent = m; modelList.appendChild(opt);
      });
      statusEl.textContent = `Found ${msg.models?.length || 0} models`;
    } else if (msg.type === "info") {
      statusEl.textContent = msg.text;
    } else if (msg.type === "history") {
      msgs.innerHTML = "";
      (msg.history || []).forEach(m => appendMessage(m.role, m.content, timeNow()));
    } else if (msg.type === "cleared") {
      msgs.innerHTML = "";
    }
  });

  vscode.postMessage({ type: "loadHistory" });
  refreshModels.click();
</script>
</body>
</html>
'@

# README
Write-File "README.md" @'
# LM Chat (Local)

Minimal VS Code extension to chat with a local LM Studio OpenAI-compatible endpoint.

## Setup & run
1. Run the creation script: `scripts\create-extension.ps1` (or `node scripts/create-files.js`)
2. Install deps: `npm install` (the PowerShell script can run this automatically)
3. Build: `npm run compile`
4. Press `F5` in VS Code to open the Extension Development Host
5. Run **Open LM Chat** from the Command Palette and set `lmstudio.apiUrl` (e.g., `http://127.0.0.1:8000`)

## Notes
- Streams expect OpenAI-style "data: {...}" chunks from `POST /v1/chat/completions` with `stream: true`.
- If your server uses a different streaming format, provide an example and the parser can be adapted.
'@

Write-Host "All files created." -ForegroundColor Green

if ($RunInstall) {
  if (Test-Path "package.json") {
    Write-Host "Running npm install..." -ForegroundColor Cyan
    npm install
    Write-Host "npm install finished." -ForegroundColor Green
  }
}

Write-Host "Done. Open this folder in VS Code and press F5 to test the extension." -ForegroundColor Green
