import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('billing workspace communicates the permanent free-only K.E.Y. model', () => {
  assert.match(app, /title="Free access"/);
  assert.match(app, /K\.E\.Y\. is free for everyone/);
  assert.match(app, /\$0 · Always free/);
  assert.match(app, /There are no subscriptions, paid tiers, or checkout flows/);
  assert.doesNotMatch(app, /\/api\/v1\/billing\/(?:plans|checkout|cancel)/);
});
