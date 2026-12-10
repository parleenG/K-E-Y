import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

function startServer(port, nodeEnv = 'test') {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      DATABASE_URL: '',
      NODE_ENV: nodeEnv,
      API_HOST: '127.0.0.1',
      API_PORT: String(port)
    },
    stdio: 'ignore'
  });
  return child;
}

async function waitForServer(port, child) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (child.exitCode !== null) throw new Error('API process exited before becoming ready');
    try {
      return await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error('API process did not become ready');
}

test('health endpoint reports API status and unconfigured database honestly', async (t) => {
  const port = 43187;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  const response = await waitForServer(port, child);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'key-api');
  assert.equal(body.dependencies.database, 'not_configured');
  assert.ok(response.headers.get('x-request-id'));
});

test('local development accepts BYOK transport but marks the response non-cacheable', async (t) => {
  const port = 43188;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);
  const response = await fetch(`http://127.0.0.1:${port}/api/not-implemented`, {
    headers: { 'x-byok-key': 'test-secret-never-echo' }
  });
  assert.equal(response.status, 501);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.text();
  assert.equal(body.includes('test-secret-never-echo'), false);
});

test('production rejects BYOK credentials sent over plain HTTP', async (t) => {
  const port = 43189;
  const child = startServer(port, 'production');
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);
  const response = await fetch(`http://127.0.0.1:${port}/api/not-implemented`, {
    headers: { 'x-byok-key': 'test-secret-never-echo' }
  });
  assert.equal(response.status, 426);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.error.code, 'HTTPS_REQUIRED');
  assert.equal(JSON.stringify(body).includes('test-secret-never-echo'), false);
});

test('unknown API routes remain explicitly unimplemented', async (t) => {
  const port = 43190;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/not-ready`);
  assert.equal(response.status, 501);
  const body = await response.json();
  assert.equal(body.error.code, 'NOT_IMPLEMENTED');
});
