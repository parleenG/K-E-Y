import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderRouter } from '../src/routes/providers.js';

test('provider router initializes with rate limiters attached to sensitive routes', () => {
  const databaseContext = {
    withUserTransaction: async () => {},
    withWorkspaceTransaction: async () => {}
  };

  const router = createProviderRouter({ databaseContext });
  const route = (path) => router.stack.find((layer) =>
    layer.route?.path === path && layer.route.methods.post
  );

  for (const path of ['/', '/:id/reconnect', '/:id/validate', '/:id/enable', '/:id/disable', '/:id/chat']) {
    const registered = route(path);
    assert.ok(registered, `expected POST ${path} to be registered`);
    // Authentication, route-specific rate limiter, and async error wrapper.
    assert.equal(registered.route.stack.length, 3, `expected rate limiting on POST ${path}`);
  }
  assert.equal(route('/:id/session/renew'), undefined, 'provider session renewal route must be removed');
});
