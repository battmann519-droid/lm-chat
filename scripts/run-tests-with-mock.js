const { spawn } = require('child_process');
const http = require('http');

const mockPort = process.env.LMSTUDIO_API_PORT || 12345;
const mockUrl = `http://127.0.0.1:${mockPort}`;

function startMock() {
  const proc = spawn(process.execPath, [require('path').join(__dirname, 'mock-server.js')], { stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.pipe(process.stdout);
  proc.stderr.pipe(process.stderr);
  return proc;
}

function waitForMock(timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    (function tryConnect() {
      const req = http.get(mockUrl, () => { req.destroy(); resolve(); });
      req.on('error', (e) => {
        if (Date.now() - start > timeoutMs) return reject(new Error('Timed out waiting for mock server'));
        setTimeout(tryConnect, 200);
      });
    })();
  });
}

(async () => {
  const mock = startMock();
  try {
    await waitForMock(5000);
    console.log('Mock server is up. Running tests...');
    const runner = spawn(process.execPath, [require('path').join(__dirname, '..', 'out', 'test', 'runTest.js')], { stdio: 'inherit', env: { ...process.env, LMSTUDIO_API_URL: mockUrl, LMCHAT_TEST_AUTOCONSENT: '1' } });
    runner.on('exit', (code) => {
      try { mock.kill(); } catch (e) {}
      process.exit(code);
    });
  } catch (e) {
    console.error('Failed to start mock server:', e);
    try { mock.kill(); } catch (er) {}
    process.exit(1);
  }
})();
