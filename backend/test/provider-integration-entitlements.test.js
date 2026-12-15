import test from 'node:test';
import assert from 'node:assert/strict';
import { getProviderIntegrationLimit } from '../src/routes/providers.js';

test('every workspace receives unlimited provider integrations on the free plan', () => {
  for (const planCode of ['free', 'plus', 'pro', 'team', 'ultimate', 'legacy', 'unknown', null, undefined]) {
    assert.equal(getProviderIntegrationLimit(planCode), null);
  }
});
