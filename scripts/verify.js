#!/usr/bin/env node
const { fetch } = require('undici');
const pkg = require('../package.json');

async function main(){
  const apiUrl = process.env.LMSTUDIO_API_URL || (pkg.contributes && pkg.contributes.configuration && pkg.contributes.configuration.properties && pkg.contributes.configuration.properties['lmstudio.apiUrl'] && pkg.contributes.configuration.properties['lmstudio.apiUrl'].default) || 'http://127.0.0.1:8000';
  const apiKey = process.env.LMSTUDIO_API_KEY || '';
  const model = process.env.LMSTUDIO_MODEL || (pkg.contributes && pkg.contributes.configuration && pkg.contributes.configuration.properties && pkg.contributes.configuration.properties['lmstudio.model'] && pkg.contributes.configuration.properties['lmstudio.model'].default) || 'gpt-4o-mini';
  const sysPrompt = process.env.LMSTUDIO_SYSTEM_PROMPT || (pkg.contributes && pkg.contributes.configuration && pkg.contributes.configuration.properties && pkg.contributes.configuration.properties['lmstudio.systemPrompt'] && pkg.contributes.configuration.properties['lmstudio.systemPrompt'].default) || 'You are a helpful assistant.';

  const prompt = process.argv.slice(2).join(' ') || 'Hello from verification test';
  const stream = process.argv.includes('--stream');

  console.log('Using API URL:', apiUrl);
  console.log('Model:', model);
  console.log('Prompt:', prompt);
  try {
    const body = { model, messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: prompt }] };
    if (stream) body.stream = true;

    const res = await fetch(`${apiUrl.replace(/\/$/,'')}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const text = await res.text();
      console.error('Model call failed:', res.status, res.statusText, '\n', text);
      process.exit(2);
    }

    if (!stream) {
      const json = await res.json();
      const content = json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? JSON.stringify(json);
      console.log('\nReply:\n', content);
      process.exit(0);
    }

    // streaming handling
    console.log('\nStreaming reply:');
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      while (!done) {
        const { value, done: d } = await reader.read();
        done = d;
        if (value) {
          const chunk = decoder.decode(value);
          process.stdout.write(chunk);
        }
      }
      console.log('\n-- stream finished --');
      process.exit(0);
    }

    // Node stream fallback
    if (res.body && res.body.on) {
      res.body.on('data', (chunk) => process.stdout.write(String(chunk)));
      res.body.on('end', () => { console.log('\n-- stream finished --'); process.exit(0); });
    } else {
      const text = await res.text();
      console.log('\nReply as text:\n', text);
      process.exit(0);
    }
  } catch (err) {
    console.error('Error calling model:', err);
    process.exit(1);
  }
}

main();
