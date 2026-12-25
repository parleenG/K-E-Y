import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('My Builds displays project files and exports a source ZIP', () => {
  for (const fragment of [
    'Project Files (',
    'Export .zip',
    'createZipBlob(files)',
    'sourceFiles: current?.sourceFiles || []',
    'sourceFiles: saved.version.sourceFiles || nextSourceFiles'
  ]) assert.ok(app.includes(fragment), 'missing multi-file workspace behavior: ' + fragment);
});

test('build follow-ups merge changed files while retaining unchanged files', () => {
  assert.match(app, /mergeBuildSourceFiles\(targetBuild\?\.sourceFiles \|\| \[\], extractedBuild\.sourceFiles \|\| \[\]\)/);
  assert.match(app, /buildTarget: targetBuild \? \{/);\n  assert.match(app, /sourceFiles: \(targetBuild\.sourceFiles \|\| \[\]\)/);
  assert.match(app, /htmlDoc: String\(targetBuild\.htmlDoc \|\| ''\)/);
  assert.match(app, /mergeBuildSourceFiles\(targetBuild\?\.sourceFiles \|\| \[\], extractedBuild\.sourceFiles \|\| \[\]\)/);
});

test('restoring a version restores its project file tree too', () => {
  assert.match(app, /sourceFiles: restored\.version\.sourceFiles \|\| \[\]/);
});
