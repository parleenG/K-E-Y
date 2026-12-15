import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const [app, providers] = await Promise.all([
  readFile(new URL('src/App.jsx', root), 'utf8'),
  readFile(new URL('../backend/src/routes/providers.js', root), 'utf8')
]);

test('K.E.Y. exposes one free access model without checkout or subscription APIs', () => {
  assert.match(app, /K\.E\.Y\. is free for everyone/);
  assert.doesNotMatch(app, /\/api\/v1\/billing\/(?:plans|checkout|cancel)/);
  assert.doesNotMatch(app, /Upgrade to \{plan\.name\}/);
});

test('provider connections have no plan-based count cap', () => {
  assert.match(providers, /export function getProviderIntegrationLimit\(\) \{ return null; \}/);
  assert.match(providers, /unlimitedIntegrations:true,access:'free'/);
  assert.doesNotMatch(providers, /PROVIDER_INTEGRATION_LIMIT_REACHED|plan_code/);
});

