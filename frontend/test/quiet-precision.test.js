import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../src/', import.meta.url);
const app = await readFile(new URL('App.jsx', root), 'utf8');
const tokens = await readFile(new URL('index.css', root), 'utf8');
const tailwind = await readFile(new URL('../tailwind.config.js', import.meta.url), 'utf8');
const orchestration = await readFile(new URL('orchestrator-polish.css', root), 'utf8');
const inventory = await readFile(new URL('../../docs/ENGINEERING-INVENTORY.md', import.meta.url), 'utf8');

test('restored K.E.Y palette and local-first typography are documented and tokenized', () => {
  for (const color of ['#f8fafc', '#ffffff', '#f1f5f9', '#0f172a', '#64748b', '#e2e8f0', '#2563eb']) {
    assert.ok(tokens.includes(color), `missing design token ${color}`);
  }
  assert.match(tokens, /--key-font-interface/);
  assert.match(tokens, /--key-font-technical/);
  assert.match(tailwind, /colors:\s*\{/);
  assert.match(inventory, /Typography decision/);
  assert.match(inventory, /ui-monospace/);
});

test('workspace startup no longer hides itself behind a timed splash gate', () => {
  assert.doesNotMatch(app, /showLanding|setShowLanding|<LandingPage/);
  assert.match(app, /h-\[100dvh\]/);
});

test('orchestration uses the shared blue accent token and supports reduced motion', () => {
  assert.match(tokens, /--key-orchestration:\s*#2563eb/);
  assert.match(orchestration, /--key-accent:\s*var\(--key-orchestration\)/);
  assert.match(orchestration, /prefers-reduced-motion/);
});
