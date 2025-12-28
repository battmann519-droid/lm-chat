import { spawn } from 'child_process';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

export interface RunShellOptions {
  command: string;
  cwd?: string;
  timeoutSeconds?: number;
}

export interface RunShellResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
}

function patternToRegex(p: string) {
  // Convert simple glob pattern to regex: replace * with a placeholder, escape special chars, then put .* back
  const token = '___GLOBSTAR___';
  const withToken = p.replace(/\*/g, token);
  const escaped = withToken.replace(/[.+?^${}()|[\\]\\]/g, '\\$&');
  const regex = '^' + escaped.replace(new RegExp(token, 'g'), '.*') + '$';
  return new RegExp(regex);
}

export function isCommandAllowed(command: string, allowlist: string[] | undefined) {
  if (!allowlist || allowlist.length === 0) return true;
  // check each pattern against the command string
  for (const pat of allowlist) {
    const re = patternToRegex(pat);
    if (re.test(command)) return true;
  }
  return false;
}

export async function runShellCommand(opts: RunShellOptions): Promise<RunShellResult> {
  const timeoutMs = (opts.timeoutSeconds ?? 30) * 1000;

  return new Promise<RunShellResult>((resolve) => {
    // spawn shell depending on platform
    const isWin = process.platform === 'win32';
    const shell = isWin ? process.env.ComSpec || 'cmd.exe' : process.env.SHELL || '/bin/sh';
    const child = spawn(shell, isWin ? ['/d', '/s', '/c', opts.command] : ['-lc', opts.command], {
      cwd: opts.cwd || process.cwd(),
      env: getSafeEnv(),
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let finished = false;

    const killTimer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch (e) {}
      // On Windows, attempt a forceful taskkill of the process tree
      if (process.platform === 'win32') {
        try { const tk = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F']); tk.on('exit', ()=>{}); } catch (e) {}
      }
    }, timeoutMs);

    if (child.stdout) child.stdout.on('data', (c) => { stdout += String(c); });
    if (child.stderr) child.stderr.on('data', (c) => { stderr += String(c); });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(killTimer);
      resolve({ stdout, stderr, code, timedOut });
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(killTimer);
      resolve({ stdout, stderr: String(err), code: null, timedOut });
    });
  });
}

function getSafeEnv() {
  // keep PATH and minimal locale
  const safe: any = { PATH: process.env.PATH || process.env.Path };
  if (process.env.TERM) safe.TERM = process.env.TERM;
  return safe;
}

export async function runShellWithLogging(opts: RunShellOptions, output?: vscode.OutputChannel): Promise<RunShellResult> {
  output?.appendLine(`[shell] run: ${opts.command} (${opts.timeoutSeconds ?? 30}s)`);
  const start = Date.now();
  const res = await runShellCommand(opts);
  const elapsed = Date.now() - start;
  output?.appendLine(`[shell] exit ${res.code} (${elapsed}ms) stdout:${String(res.stdout).slice(0,1000)} stderr:${String(res.stderr).slice(0,1000)} timedOut:${res.timedOut}`);
  return res;
}
