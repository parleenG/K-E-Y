import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

function startServer(port, nodeEnv = 'test', extraEnv = {}) {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      DATABASE_URL: '',
      KEY_WORKER_DATABASE_URL: '',
      NODE_ENV: nodeEnv,
      API_HOST: '127.0.0.1',
      API_PORT: String(port),
      ...extraEnv
    },
    stdio: 'ignore'
  });
  return child;
}

async function waitForServer(port, child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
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
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, 'degraded');
  assert.equal(body.checks.database, 'unavailable');
  assert.equal(body.checks.credentialStore, 'process_memory');
  assert.equal(body.checks.taskWorker, 'not_configured');
  assert.equal(body.dependencies.credentialStore, 'process_memory');
  assert.equal(body.service, 'key-api');
  assert.equal(body.dependencies.database, 'not_configured');
  assert.ok(response.headers.get('x-request-id'));
  const localOriginResponse = await fetch(`http://127.0.0.1:${port}/api/health`, {
    headers: { Origin: 'http://100.66.34.126:5173' }
  });
  assert.equal(localOriginResponse.headers.get('access-control-allow-origin'), 'http://100.66.34.126:5173');
});

test('client-supplied provider credentials are rejected in every environment', async (t) => {
  const port = 43188;
  const child = startServer(port);
  t.after(() => child.kill('SIGTERM'));
  await waitForServer(port, child);
  const response = await fetch(`http://127.0.0.1:${port}/api/not-implemented`, {
    headers: { 'x-byok-key': 'test-secret-never-echo' }
  });
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.error.code, 'CLIENT_CREDENTIALS_REJECTED');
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


test('platform PORT takes precedence over API_PORT', async (t) => {
  const platformPort = 43191;
  const fallbackPort = 43192;
  const child = startServer(fallbackPort, 'test', { PORT: String(platformPort) });
  t.after(() => child.kill('SIGTERM'));
  const response = await waitForServer(platformPort, child);
  assert.equal(response.status, 503);
});
