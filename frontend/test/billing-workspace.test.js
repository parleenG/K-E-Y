import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('billing and pricing navigation are absent from the product shell', () => {
  assert.doesNotMatch(app, /id:\s*['"]billing['"]|Plans & Billing|BillingAndPlansWorkspace/);
  assert.doesNotMatch(app, /\/api\/v1\/billing\/(?:plans|checkout|cancel)/);
  assert.match(app, /id:\s*['"]skills-plugins['"]/);
  assert.match(app, /GitHub Skills & Plugins/);
  assert.match(app, /function SkillsPluginsWorkspace\(/);
});
