import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/orchestrator-polish.css', import.meta.url), 'utf8');

test('orchestrator workspace exposes distinct empty and active polish hooks', () => {
  assert.match(app, /key-orchestrator--empty/);
  assert.match(app, /key-orchestrator--active/);
  assert.match(app, /key-orchestrator__composer/);
  assert.match(app, /key-orchestrator__suggestions/);
});

test('orchestrator prompt fields have accessible labels', () => {
  assert.match(app, /aria-label="Describe the objective for KEY"/);
  assert.match(app, /aria-label="Send a follow-up objective"/);
});

test('composer supports auto-growing text, safe file drops, and real cancellation', () => {
  assert.match(app, /growComposerTextarea\(composerInputRef\.current\)/);
  assert.match(app, /onDrop=\{handleFileDrop\}/);
  assert.match(app, /MAX_ORCHESTRATION_TOTAL_BYTES/);
  assert.match(app, /activeRunToStop/);
  assert.match(app, /onClick=\{\(\) => onCancelRun\(activeRunToStop\.id\)\}/);
  assert.match(app, /aria-label="Stop the active orchestration run"/);
  assert.doesNotMatch(app, /setExecutionMode|DAG Mode/);
});

test('chat displays persisted execution activity, task IDs, timestamps and dependencies', () => {
  assert.match(app, /run\.events\.slice\(0, 8\)/);
  assert.match(app, /Persisted task ID:/);
  assert.match(app, /inspectedTask\.dependencies/);
  assert.match(app, /inspectedTask\.updatedAt/);
});

test('task queue rows use keyboard-operable controls to inspect persisted tasks', () => {
  assert.match(app, /aria-label=\{`Inspect task \$\{task\.id\}: \$\{task\.title\}`\}/);
  assert.match(app, /type="button"[\s\S]*?aria-label=\{`Inspect task/);
});

test('task map names real dependencies without implying a fabricated graph', () => {
  assert.match(app, /Task Map/);
  assert.match(app, /task\.dependencies\?\.length \? 'Depends on' : 'No prerequisites'/);
  assert.match(app, /aria-pressed=\{viewMode === 'topology'\}/);
  assert.match(app, /aria-pressed=\{viewMode === 'list'\}/);
});

test('orchestrator polish supports keyboard focus, mobile layout and reduced motion', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /max-width: 640px/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
