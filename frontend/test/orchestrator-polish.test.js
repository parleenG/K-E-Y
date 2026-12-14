import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/orchestrator-polish.css', import.meta.url), 'utf8');

test('orchestrator workspace exposes distinct empty and active polish hooks', () => {
  assert.match(app, /key-orchestrator--empty/);
  assert.match(app, /key-orchestrator--active/);
  assert.match(app, /key-orchestrator__composer/);
  assert.doesNotMatch(app, /key-orchestrator__intro|key-orchestrator__suggestions/);
});

test('orchestrator prompt fields have accessible labels', () => {
  assert.match(app, /aria-label="Describe the objective for KEY"/);
  assert.match(app, /aria-label="Send a follow-up objective"/);
});

test('orchestrator polish supports keyboard focus, mobile layout and reduced motion', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /max-width: 640px/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
