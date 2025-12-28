/**
 * scripts/create-files.js
 * Node helper to create the extension files programmatically (alternative to running the PowerShell script)
 */

const fs = require('fs');
const path = require('path');

function write(p, content){
  const full = path.resolve(p);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  console.log('Wrote', p);
}

// Minimal invocation: run this script after copying contents from the repo (or run the PowerShell script instead)
console.log('If you prefer, run the PowerShell script: scripts/create-extension.ps1');
