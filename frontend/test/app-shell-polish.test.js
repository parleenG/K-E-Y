import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/app-shell-polish.css', import.meta.url), 'utf8');

test('K.E.Y. app shell uses its own product identity', () => {
  assert.match(app, /K\.E\.Y\./);
  assert.doesNotMatch(app, />\s*RX\s*</);
  assert.match(html, /<title>K\.E\.Y\./);
  assert.match(html, /K\.E\.Y\. — AI multi-agent orchestration workspace/);
});

test('mobile navigation is a keyboard-accessible modal drawer', () => {
  for (const fragment of [
    'role="dialog"',
    'aria-modal="true"',
    'aria-label="Main navigation"',
    'mobileNavPanelRef',
    'mobileNavCloseRef',
    "event.key === 'Escape'",
    "event.key !== 'Tab'",
    'aria-expanded={mobileNavOpen}',
    "aria-current={active ? 'page' : undefined}"
  ]) assert.ok(app.includes(fragment), 'missing mobile navigation behavior: ' + fragment);
});

test('header exposes backend availability without claiming sync while signed out', () => {
  assert.match(app, /role="status"/);
  assert.match(app, /backendOnline \? \(authUser \? 'Workspace connected' : 'API online'\) : 'Standalone mode'/);
  assert.match(app, /Sign in to sync workspace data/);
});

test('app shell styles preserve focus visibility and reduced-motion preferences', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
