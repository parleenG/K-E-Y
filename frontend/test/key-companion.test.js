import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/KeyCompanion.jsx', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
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
  assert.ok(source.includes("JSON.stringify({ messages: history })") || source.includes("JSON.stringify({ messages: history, includeWorkspaceContext: isMaxPro && workspaceContextEnabled, workspaceId: localStorage.getItem('key_workspace_id') || undefined })"));
});

test('MAX monitoring reports index freshness and bounded source coverage', () => {
  assert.match(source, /Index refreshed:/);
  assert.match(source, /Coverage is bounded:/);
  assert.match(source, /atLimitSources/);
});

test('MAX recognizes navigation commands using word boundaries', () => {
  assert.ok(source.includes(String.raw`navigate to)\b`));
  assert.ok(source.includes(String.raw`/\b(connect providers|show agents|open settings)`));
  assert.ok(!source.includes(String.raw`navigate to)\\b`));
});


test('MAX includes persistent in-app alert preferences and exact-report acknowledgement controls', () => {
  assert.match(source, /\/api\/v1\/max\/monitoring\/preferences/);
  assert.match(source, /\/api\/v1\/max\/monitoring\/acknowledge/);
  assert.match(source, /reportHash: monitoringState\.reportHash/);
  assert.match(source, /Mark report as reviewed/);
  assert.match(source, /Muting alerts does not stop scheduled monitoring/);
});

test('MAX shows a visible companion indicator for an unacknowledged, unmuted monitoring report', () => {
  assert.match(source, /key-companion-alert-dot/);
  assert.match(source, /New MAX monitoring report needs review/);
  assert.match(source, /monitoringState\.showInAppAlert/);
});


test('MAX monitoring follows the active authenticated workspace selection', () => {
  assert.match(source, /localStorage\.getItem\('key_workspace_id'\)/);
  assert.match(source, /identity\.workspaces\?\.find\(\(workspace\) => workspace\.id === preferredWorkspaceId\)/);
  assert.match(source, /window\.setInterval\(refresh, 60000\)/);
  assert.match(source, /current\.workspaceId === workspaceId \? current :/);
  assert.match(source, /showInAppAlert: false/);
});


test('MAX acknowledgement callback tracks the latest report hash after polling refreshes', () => {
  const callback = source.match(/const acknowledgeMaxReport = useCallback\([\s\S]*?\n  \}, \[([^\]]+)\]\);/);
  assert.ok(callback, 'acknowledgement callback must remain memoized');
  assert.match(callback[1], /monitoringState\.reportHash/);
});


test('MAX refreshes the latest report immediately when acknowledgement loses a report race', () => {
  assert.match(source, /response\.status === 409 && body\?\.error\?\.code === 'REPORT_CHANGED'/);
  assert.match(source, /\/api\/v1\/max\/monitoring\?workspaceId=/);
  assert.match(source, /A newer monitoring report arrived\. I have loaded it/);
});


test('MAX never displays an unapproved default price or enables unavailable checkout', () => {
  assert.match(source, /MAX Pro pricing will be announced before checkout is enabled/);
  assert.match(source, /disabled={!maxSubscription\.billingAvailable \|\| checkoutLoading}/);
  assert.match(source, /maxSubscription\.product\?\.currency/);
  assert.doesNotMatch(source, /priceMinor\s*:\s*199|priceMinor\s*\?\?\s*199/);
});


test('MAX Pro workspace context is opt-in and uses the active workspace id', () => {
  assert.match(source, /key_max_workspace_context/);
  assert.match(source, /includeWorkspaceContext: isMaxPro && workspaceContextEnabled/);
  assert.match(source, /workspaceId: localStorage.getItem\('key_workspace_id'\)/);
  assert.match(source, /Workspace context in MAX chats/);
  assert.match(appSource, /localStorage.setItem\('key_workspace_id', workspaceId\)/);
});
