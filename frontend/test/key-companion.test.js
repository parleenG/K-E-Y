import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/KeyCompanion.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/key-companion.css', import.meta.url), 'utf8');

test('MAX is the default companion name and users can rename it', () => {
  assert.match(source, /DEFAULT_NAME\s*=\s*'MAX'/);
  assert.match(source, /Companion name/);
  assert.match(source, /localStorage\.setItem\(PROFILE_KEY/);
});

test('companion exposes the documented KeyBot guidance SDK', () => {
  for (const method of ['registerGuide', 'guideTo', 'findAndGuide', 'speak', 'setExpression', 'openChat', 'closeChat', 'setName']) assert.match(source, new RegExp(method));
});

test('companion guides real workspace pages and excludes demo credential shortcuts', () => {
  for (const page of ['providers', 'agents', 'tasks', 'usage', 'settings']) assert.ok(source.includes("id: '" + page + "'"));
  assert.doesNotMatch(source, /sk-key-demo|Instant Demo Unlock|isProUnlocked|runAutonomousPageCrawl/);
  assert.match(css, /key-companion-target/);
});

test('companion includes reduced-motion and small-screen support', () => {
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /max-width:520px/);
});

test('MAX uses a separate managed inference service for general conversation', () => {
  assert.match(source, /fetch\('\/api\/v1\/max\/chat'/);
  assert.match(source, /key-companion-managed-note/);
  assert.match(source, /independent reasoning service is not connected yet/);
  assert.match(source, /JSON\.stringify\(\{ messages: history \}\)/);
});

test('MAX never displays an unapproved default price or enables unavailable checkout', () => {
  assert.match(source, /MAX Pro pricing will be announced before checkout is enabled/);
  assert.match(source, /disabled={!maxSubscription\.billingAvailable \|\| checkoutLoading}/);
  assert.match(source, /\^\[A-Z\]\{3\}\$/.test(maxSubscription.product\?\.currency/);
  assert.doesNotMatch(source, /priceMinor\s*:\s*199|priceMinor\s*\?\?\s*199/);
});

test('MAX recognizes navigation commands using word boundaries', () => {
  assert.ok(source.includes(String.raw`navigate to)\b`));
  assert.ok(source.includes(String.raw`/\b(connect providers|show agents|open settings)`));
  assert.ok(!source.includes(String.raw`navigate to)\\b`));
});
