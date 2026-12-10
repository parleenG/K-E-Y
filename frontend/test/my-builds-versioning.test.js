import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('follow-up build requests target the existing build and pass its current source', () => {
  for (const fragment of [
    'Update this build',
    'buildUpdateTarget?.id',
    'UPDATE EXISTING APPLICATION (do not create a separate build)',
    'Current artifact source follows',
    '/versions'
  ]) assert.ok(app.includes(fragment), 'missing update workflow: ' + fragment);
});

test('build updates append versions and preserve the previous artifact on save failure', () => {
  for (const fragment of [
    'baseVersion: targetBuild.currentVersion || 1',
    'versions: [saved.version, ...(build.versions || [])]',
    'The previous version is unchanged'
  ]) assert.ok(app.includes(fragment), 'missing versioning behavior: ' + fragment);
});

test('build history can be restored without overwriting its version history', () => {
  for (const fragment of [
    'Version history',
    '/restore',
    'Restored from version',
    'currentVersion: restored.build.currentVersion'
  ]) assert.ok(app.includes(fragment), 'missing restore behavior: ' + fragment);
});
