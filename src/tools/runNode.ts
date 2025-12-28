import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import * as vscode from 'vscode';

export interface RunNodeOptions {
  code: string; // JavaScript code to run
  timeoutSeconds?: number; // max execution time
  captureStdout?: boolean; // default true
}

export interface RunNodeResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
}

export async function runNodeSnippet(options: RunNodeOptions): Promise<RunNodeResult> {
  const timeoutMs = (options.timeoutSeconds ?? 30) * 1000;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmchat-node-'));
  const file = path.join(tmpDir, 'snippet.js');
  // Write the code to a temp file
  fs.writeFileSync(file, options.code, { encoding: 'utf8' });

  return new Promise<RunNodeResult>((resolve) => {
    const nodeExec = getNodeExec();
    const child = spawn(nodeExec, [file], {
      env: getSafeEnv(),
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let finished = false;

    const killTimer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch (e) {}
    }, timeoutMs);

    if (child.stdout) child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    if (child.stderr) child.stderr.on('data', (chunk) => { stderr += String(chunk); });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(killTimer);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
      resolve({ stdout, stderr, code, timedOut });
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(killTimer);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
      resolve({ stdout, stderr: String(err), code: null, timedOut });
    });
  });
}

function getSafeEnv() {
  // Provide a minimal environment: keep PATH so node can run
  const safe: any = { PATH: process.env.PATH || process.env.Path };
  // Add minimal locale
  if (process.env.TERM) safe.TERM = process.env.TERM;
  return safe;
}

// Determine a node executable to run snippets. If the current process.execPath
// looks like a node binary (e.g., 'node' or 'node.exe') use it, otherwise fall
// back to 'node' and rely on PATH.
function getNodeExec(): string {
  const name = path.basename(process.execPath).toLowerCase();
  if (name.startsWith('node')) return process.execPath;
  return 'node';
}

// Utility to run snippet and also log to an output channel if provided
export async function runNodeWithLogging(opts: RunNodeOptions, output?: vscode.OutputChannel): Promise<RunNodeResult> {
  output?.appendLine(`[node] exec: snippet (${opts.timeoutSeconds ?? 30}s)`);
  const start = Date.now();
  const res = await runNodeSnippet(opts);
  const elapsed = Date.now() - start;
  output?.appendLine(`[node] exit ${res.code} (${elapsed}ms) stdout:${String(res.stdout).slice(0, 1000)} stderr:${String(res.stderr).slice(0, 1000)} timedOut:${res.timedOut}`);
  return res;
}
