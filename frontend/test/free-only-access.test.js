import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const [app, providers] = await Promise.all([
  readFile(new URL('src/App.jsx', root), 'utf8'),
  readFile(new URL('../backend/src/routes/providers.js', root), 'utf8')
]);

test('K.E.Y. has no pricing, checkout, or subscription surface', () => {
  assert.doesNotMatch(app, /Plans & Billing|BillingAndPlansWorkspace|Upgrade to \{plan\.name\}/);
  assert.doesNotMatch(app, /\/api\/v1\/billing\/(?:plans|checkout|cancel)/);
});

test('provider connections follow the free-product integration policy', () => {
  assert.match(providers, /export function getProviderIntegrationLimit\(\) \{ return null; \}/);
  assert.match(providers, /unlimitedIntegrations:true,access:'free'/);
  assert.doesNotMatch(providers, /PROVIDER_INTEGRATION_LIMIT_REACHED|plan_code/);
});
