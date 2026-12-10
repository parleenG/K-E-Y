import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const port = 43187;
const child = spawn(process.execPath, ['src/server.js'], {
  cwd: new URL('..', import.meta.url),
  env: { ...process.env, API_HOST: '127.0.0.1', API_PORT: String(port) },
  stdio: 'ignore'
});

test('health endpoint reports API status and unconfigured database honestly', async (t) => {
  t.after(() => child.kill('SIGTERM'));
  let response;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      response = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(response, 'API process should start and accept requests');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'key-api');
  assert.equal(body.dependencies.database, 'not_configured');
});
