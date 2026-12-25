import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../src/server.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../../frontend/src/App.jsx', import.meta.url), 'utf8');

test('development API accepts both standard local frontend origins by default', () => {
  assert.match(server, /localDevelopmentOrigins=isProduction\?\[\]:\['http:\/\/localhost:5173','http:\/\/127\.0\.0\.1:5173'\]/);
  assert.match(server, /WEB_ORIGINS/);
});

test('sign-in displays safe backend auth errors instead of masking every failure as bad credentials', () => {
  assert.match(app, /const data = await res\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);
  assert.match(app, /data\?\.error\?\.message/);
  assert.match(app, /account eligibility/);
});
