import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const tokensUrl = new URL('../src/index.css', import.meta.url);
const teamStylesUrl = new URL('../src/agent-teams.css', import.meta.url);

function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrastRatio(first, second) {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test('K.E.Y typography and Agent Teams component boundaries meet contrast targets', async () => {
  const tokens = await readFile(tokensUrl, 'utf8');
  const styles = await readFile(teamStylesUrl, 'utf8');
  const value = (name) => tokens.match(new RegExp('--' + name + ':\\s*(#[0-9A-Fa-f]{6})'))?.[1];
  assert.ok(contrastRatio(value('key-ink'), value('key-surface')) >= 4.5);
  assert.ok(contrastRatio(value('key-muted'), value('key-canvas')) >= 4.5);
  assert.ok(contrastRatio(value('key-border-strong'), value('key-canvas')) >= 3);
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion/);
});
