import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

function startServer(port) {
  return spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      DATABASE_URL: '',
      KEY_CREDENTIAL_REDIS_URL: '',
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: String(port)
    },
    stdio: 'ignore'
  });
}
async function waitForServer(port, child) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error('API process exited before becoming ready');
    try { return await fetch(`http://127.0.0.1:${port}/api/v1/health`); }
    catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
  }
  throw new Error('API process did not become ready');
}

test('extensions GitHub search validates category, sort and page before calling GitHub', async (t) => {
  const port = 43196;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);

  const cases = [
    ['/api/v1/extensions/github/search?category=unknown', 'INVALID_CATEGORY'],
    ['/api/v1/extensions/github/search?sort=owner', 'INVALID_SORT'],
    ['/api/v1/extensions/github/search?page=0', 'INVALID_PAGE'],
    ['/api/v1/extensions/github/search?q=bad%00query', 'INVALID_SEARCH']
  ];
  for (const [path, code] of cases) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.equal(response.status, 400, path);
    const body = await response.json();
    assert.equal(body.error.code, code, path);
  }
});

test('extensions GitHub search returns normalized upstream failure without leaking details', async (t) => {
  const port = 43197;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/extensions/github/search?category=all`);
  const body = await response.json();
  if (response.status >= 500) {
    assert.ok(['GITHUB_UNAVAILABLE','GITHUB_RATE_LIMITED','GITHUB_SEARCH_FAILED'].includes(body.error.code));
    assert.equal(JSON.stringify(body).includes('api.github.com'), false);
  } else {
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(body.items));
  }
});
