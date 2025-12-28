import * as vscode from 'vscode';

const MAX_LINES = 200;
const lines: string[] = [];
const channel = vscode.window.createOutputChannel('LM Chat');

export function appendLine(s: string) {
  try { channel.appendLine(s); } catch (e) {}
  lines.push(s);
  if (lines.length > MAX_LINES) lines.shift();
}

export function getRecentLines(n = 50): string[] {
  return lines.slice(-n);
}
