import * as assert from 'assert';
import * as http from 'http';

suite('Model behavior tests', () => {
  test('omits model property by default when calling server', async () => {
    let receivedBody: any = null;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => body += c);
      req.on('end', () => {
        try { receivedBody = JSON.parse(body); } catch { receivedBody = body; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [ { message: { content: 'ok-from-server' } } ] }));
      });
    }).listen(0);

    await new Promise<void>((resolve) => server.on('listening', resolve));
    const port = (server.address() as any).port;

    const extModule = require('../../../dist/extension');
    const reply = await extModule.callModelFromUrl('ping', [], `http://127.0.0.1:${port}`, undefined, 'You are a helpful assistant.', false);

    server.close();

    assert.ok(typeof reply === 'string' && reply.includes('ok-from-server'));
    assert.ok(receivedBody && typeof receivedBody === 'object', 'server did not receive JSON body');
    assert.strictEqual(receivedBody.model, undefined, 'model should not be present by default');
  });

  test('gives helpful diagnostic when server responds with model-related error', async () => {
    const server = http.createServer((req, res) => {
      // respond with a 400 and a message indicating model was missing
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Model required: specify a model');
    }).listen(0);

    await new Promise<void>((resolve) => server.on('listening', resolve));
    const port = (server.address() as any).port;

    const extModule = require('../../../dist/extension');
    try {
      await extModule.callModelFromUrl('ping', [], `http://127.0.0.1:${port}`, undefined, 'You are a helpful assistant.', false);
      assert.fail('Expected callModelFromUrl to throw');
    } catch (err: any) {
      const msg = String(err?.message || '');
      assert.ok(msg.toLowerCase().includes('model'), 'error should mention model');
      assert.ok(msg.includes('LM Chat no longer sends a model'), 'error should include hint about model being managed by server');
    } finally {
      server.close();
    }
  });
});
