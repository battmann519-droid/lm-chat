#!/usr/bin/env node
const { fetch } = require('undici');
const pkg = require('../package.json');

(async function main(){
  const apiUrl = process.env.LMSTUDIO_API_URL || (pkg.contributes && pkg.contributes.configuration && pkg.contributes.configuration.properties && pkg.contributes.configuration.properties['lmstudio.apiUrl'] && pkg.contributes.configuration.properties['lmstudio.apiUrl'].default) || 'http://127.0.0.1:8000';
  const apiKey = process.env.LMSTUDIO_API_KEY || '';
  console.log('Fetching models from:', apiUrl);
  try {
    const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/models`, {
      headers: { ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }
    });
    const text = await res.text();
    console.log('Status:', res.status, res.statusText);
    try {
      const json = JSON.parse(text);
      console.log('Models:', JSON.stringify(json.data?.map(m=>m.id), null, 2));
    } catch (e) {
      console.log('Response body:', text);
    }
    process.exit(0);
  } catch (err) {
    console.error('Error fetching models:', err.message);
    if (err.cause) console.error('Cause:', err.cause);
    console.error(err.stack || err);
    process.exit(2);
  }
})();
