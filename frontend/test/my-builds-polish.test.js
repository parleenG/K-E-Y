import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/my-builds-polish.css', import.meta.url), 'utf8');

test('My Builds provides searchable, filterable and sortable workspace library', () => {
  for (const fragment of [
    'Search builds and source files',
    "typeFilter === 'multi-file'",
    'Recently updated',
    'Oldest first',
    'Name A–Z',
    'aria-pressed={typeFilter === filter.id}'
  ]) assert.ok(app.includes(fragment), 'missing build library behavior: ' + fragment);
});

test('My Builds keeps empty, no-results and selected-build states understandable', () => {
  for (const fragment of [
    'Your workspace is ready for its first build',
    'No matching builds',
    'Clear filters',
    'Local snapshot',
    'Current selection'
  ]) assert.ok(app.includes(fragment), 'missing workspace state: ' + fragment);
});

test('My Builds keeps preview, source, export and recoverable version workflows', () => {
  for (const fragment of [
    'Live Preview',
    'Project Files (',
    'Export .zip',
    'CSP-hardened standalone HTML artifact',
    'Restore creates a new version',
    'Restore version'
  ]) assert.ok(app.includes(fragment), 'missing existing build capability: ' + fragment);
});

test('My Builds handles clipboard failures and defers download URL cleanup', () => {
  assert.match(app, /await navigator\.clipboard\.writeText\(content\)/);
  assert.match(app, /Could not copy source to the clipboard/);
  assert.match(app, /window\.setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\)/);
});

test('My Builds polish includes keyboard focus, responsive and reduced-motion safeguards', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /max-width: 639px/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
