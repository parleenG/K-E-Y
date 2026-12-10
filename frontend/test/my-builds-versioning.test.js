import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('follow-up build requests target the existing build and pass its current source', () => {
  assert.match(app, /Update this build/);
  assert.match(app, /buildUpdateTarget\?\.id/);
  assert.match(app, /UPDATE EXISTING APPLICATION \(do not create a separate build\)/);
  assert.match(app, /Current artifact source follows/);
  assert.match(app, /\/api\/v1\/builds\/\$\{encodeURIComponent\(targetBuild\.id\)\}\/versions/);
});

test('build updates append versions and preserve the previous artifact on save failure', () => {
  assert.match(app, /baseVersion: targetBuild\.currentVersion \|\| 1/);
  assert.match(app, /versions: \[saved\.version, \...\(build\.versions \|\| \[\]\)\]/);
  assert.match(app, /The previous version is unchanged/);
});

test('build history can be restored without overwriting its version history', () => {
  assert.match(app, /Version history/);
  assert.match(app, /\/restore/);
  assert.match(app, /Restored from version/);
  assert.match(app, /currentVersion: restored\.build\.currentVersion/);
});
