const http = require('http');
const url = require('url');
const port = process.env.LMSTUDIO_API_PORT ? Number(process.env.LMSTUDIO_API_PORT) : 12345;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  if (req.method === 'GET' && parsed.pathname === '/v1/models') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ data: [ { id: 'mock-1' }, { id: 'mock-2' } ] }));
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/v1/chat/completions') {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
      const stream = body.stream === true;
      if (!stream) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [ { message: { content: 'mock-reply' } } ] }));
        return;
      }
      // stream simulated as SSE
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const chunk = { choices: [ { delta: { content: 'mock-' } } ] };
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      setTimeout(() => {
        const chunk2 = { choices: [ { delta: { content: 'reply' } } ] };
        res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }, 50);
    });
    return;
  }

  // default 404
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(port, () => {
  console.log(`Mock LM server listening on http://127.0.0.1:${port}`);
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
