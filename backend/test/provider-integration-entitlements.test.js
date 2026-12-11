import test from 'node:test';
import assert from 'node:assert/strict';
import { getProviderIntegrationLimit } from '../src/routes/providers.js';

test('provider integration limits match the five subscription tiers', () => {
  assert.equal(getProviderIntegrationLimit('free'), 2);
  assert.equal(getProviderIntegrationLimit('plus'), 4);
  assert.equal(getProviderIntegrationLimit('pro'), 7);
  assert.equal(getProviderIntegrationLimit('team'), 15);
  assert.equal(getProviderIntegrationLimit('ultimate'), null);
});

test('provider integration plan lookup is case-insensitive and rejects unknown plans', () => {
  assert.equal(getProviderIntegrationLimit('ULTIMATE'), null);
  assert.equal(getProviderIntegrationLimit('Free'), 2);
  assert.equal(getProviderIntegrationLimit('enterprise'), undefined);
  assert.equal(getProviderIntegrationLimit(null), 2);
});
