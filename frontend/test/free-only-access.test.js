import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const [app, providers, legacyProviders, max, maxUtils] = await Promise.all([
  readFile(new URL('src/App.jsx', root), 'utf8'),
  readFile(new URL('../backend/src/routes/providers.js', root), 'utf8'),
  readFile(new URL('src/ProvidersPage.jsx', root), 'utf8'),
  readFile(new URL('src/components/max/MaxCompanion.jsx', root), 'utf8'),
  readFile(new URL('src/components/max/max-companion-utils.js', root), 'utf8')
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
  assert.match(legacyProviders, /All supported provider connections and models are available free/);
  assert.doesNotMatch(legacyProviders, /Plus|Ultimate subscription|Subscription tier:/);
});

test('MAX has no paid tier and remains isolated from user BYOK credentials', () => {
  assert.match(max, /MAX Free/);
  assert.doesNotMatch(max, /MAX Pro|planned add-on|checkout|subscription verification/);
  assert.doesNotMatch(maxUtils, /proFeatureDescriptions/);
  assert.match(maxUtils, /label: 'Free access'/);
});
