import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/KeyCompanion.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/key-companion.css', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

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
  assert.match(source, /JSON\.stringify\(\{ messages: history, includeWorkspaceContext: isMaxPro && workspaceContextEnabled, workspaceId: localStorage\.getItem\('key_workspace_id'\)/);
});


test('MAX sends the active workspace selection with Pro workspace context requests', () => {
  assert.match(source, /workspaceId: localStorage\.getItem\('key_workspace_id'\)/);
});


test('K.E.Y. persists the authenticated active workspace ID for MAX', () => {
  assert.match(appSource, /localStorage\.setItem\('key_workspace_id', workspaceId\)/);
  assert.match(appSource, /\}, \[workspaceId\]\)/);
});


test('MAX Pro workspace context requires an explicit, persistent user preference', () => {
  assert.match(source, /localStorage\.getItem\('key_max_workspace_context'\) === 'enabled'/);
  assert.match(source, /localStorage\.setItem\('key_max_workspace_context'/);
  assert.match(source, /Workspace context in MAX chats/);
  assert.match(source, /aria-pressed=\{workspaceContextEnabled\}/);
  assert.match(source, /Prompts, chat contents, credentials and generated source are excluded/);
  assert.match(css, /key-companion-context-preference/);
});


test('MAX uses deterministic product help when managed inference is not configured', () => {
  assert.match(source, /getOfflineMaxReply\(query\)/);
  assert.match(source, /error\.code === 'MAX_INFERENCE_NOT_CONFIGURED'/);
  assert.match(source, /run the available workspace reports/);
});


test('MAX keeps conversation requests within backend message and total-context limits', () => {
  assert.match(source, /query\.length > 4000/);
  assert.match(source, /content: String\(message\.text \|\| ''\)\.slice\(-4000\)/);
  assert.match(source, /query\.length\) > 12000/);
});


test('MAX recognizes navigation commands using word boundaries', () => {
  assert.ok(source.includes(String.raw`navigate to)\b`));
  assert.ok(source.includes(String.raw`/\b(connect providers|show agents|open settings)`));
  assert.ok(!source.includes(String.raw`navigate to)\\b`));
});

test('MAX workspace context callback tracks current Pro entitlement and opt-in preference', () => {
  assert.ok(source.includes('}, [messages, showBubble, speak, isMaxPro, workspaceContextEnabled]);'));
});

test('MAX displays managed reasoning readiness without exposing provider credentials', () => {
  assert.ok(source.includes("fetch('/api/v1/max/chat/status'"));
  assert.match(source, /managedServiceState === 'not-configured'/);
  assert.match(source, /will not fall back to your provider credentials/);
});

