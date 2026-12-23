import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../src/', import.meta.url);
const app = await readFile(new URL('App.jsx', root), 'utf8');
const tokens = await readFile(new URL('index.css', root), 'utf8');
const tailwind = await readFile(new URL('../tailwind.config.js', import.meta.url), 'utf8');
const orchestration = await readFile(new URL('orchestrator-polish.css', root), 'utf8');
const inventory = await readFile(new URL('../../docs/ENGINEERING-INVENTORY.md', import.meta.url), 'utf8');

test('Quiet Precision palette and accessible typography hierarchy are documented and tokenized', () => {
  for (const color of ['#F5F4F0', '#FFFFFF', '#ECEBE5', '#18221C', '#59645D', '#C8CDC4', '#7D897F', '#3F5748', '#DCE5DD', '#D5A45B', '#A94F49', '#356447', '#4F6878']) {
    assert.ok(tokens.includes(color), `missing design token ${color}`);
  }
  assert.match(tokens, /--key-font-interface/);
  assert.match(tokens, /--key-font-heading/);
  assert.match(tokens, /--key-font-technical/);
  assert.match(tokens, /--key-border-strong: #7D897F/);
  assert.match(tailwind, /colors:\s*\{/);
  assert.match(inventory, /Typography decision/);
  assert.match(inventory, /ui-monospace/);
});

test('workspace startup no longer hides itself behind a timed splash gate', () => {
  assert.doesNotMatch(app, /showLanding|setShowLanding|<LandingPage/);
  assert.match(app, /h-\[100dvh\]/);
});

test('orchestration uses the steel-blue accent without decorative gradient treatment', () => {
  assert.match(orchestration, /--key-accent:\s*var\(--key-orchestration\)/);
  assert.doesNotMatch(orchestration, /gradient\(/i);
  assert.match(orchestration, /prefers-reduced-motion/);
});

function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrastRatio(first, second) {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test('text and component-boundary tokens meet WCAG AA contrast thresholds', async () => {
  const tokens = await readFile(tokensUrl, 'utf8');
  const value = (name) => tokens.match(new RegExp('--' + name + ':\\s*(#[0-9A-Fa-f]{6})'))?.[1];
  const canvas = value('key-canvas');
  const surface = value('key-surface');
  const ink = value('key-ink');
  const muted = value('key-muted');
  const border = value('key-border-strong');
  assert.ok(contrastRatio(ink, surface) >= 4.5);
  assert.ok(contrastRatio(muted, canvas) >= 4.5);
  assert.ok(contrastRatio(border, canvas) >= 3);
});
