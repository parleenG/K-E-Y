import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createMaxSubscriptionRouter } from '../src/routes/max-subscription.js';
import { hasMaxProAccess, maxSubscriptionPayload } from '../src/max/subscription.js';

function fixture(record = null, billingProvider = null, priceMinor = null, currency = null) {
  const userId = randomUUID();
  const secret = 'A'.repeat(64);
  const db = {
    async query(sql, values = []) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) return { rowCount: 1, rows: [{ id: userId, email: 'max@key.test', display_name: 'MAX User', email_verified_at: null, age_attested_at: new Date(), created_at: new Date() }] };
      if (sql.startsWith('UPDATE sessions')) return { rowCount: 1, rows: [] };
      if (sql.includes('SELECT w.id,w.name,m.role')) return { rowCount: 1, rows: [{ id: randomUUID(), name: 'Workspace', role: 'owner' }] };
      if (sql.includes('FROM public.max_subscriptions')) {
        assert.deepEqual(values, [userId]);
        return { rowCount: record ? 1 : 0, rows: record ? [record] : [] };
      }
      throw new Error('Unexpected SQL in MAX subscription test: ' + sql);
    }
  };
  const databaseContext = {
    async withUserTransaction(id, operation) { assert.equal(id, userId); return operation(db); }
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/max/subscription', createMaxSubscriptionRouter({ databaseContext, billingProvider, priceMinor, currency }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }));
  return { app, userId, secret };
}

async function withServer(fx, callback) {
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try { return await callback('http://127.0.0.1:' + server.address().port + '/api/v1/max/subscription'); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('MAX Free is independent from the K.E.Y. workspace plan and has no Pro access', () => {
  const payload = maxSubscriptionPayload(null, { priceMinor: null, currency: null });
  assert.equal(payload.subscription.planCode, 'free');
  assert.equal(payload.subscription.hasProAccess, false);
  assert.equal(payload.product.priceMinor, null);
  assert.equal(payload.product.currency, null);
  assert.equal(payload.product.interval, 'month');
});

test('MAX Pro access requires a valid active subscription period', () => {
  const now = new Date('2026-12-12T00:00:00.000Z');
  assert.equal(hasMaxProAccess({ plan_code: 'pro', subscription_status: 'active', current_period_end: '2026-12-13T00:00:00.000Z' }, now), true);
  assert.equal(hasMaxProAccess({ plan_code: 'pro', subscription_status: 'past_due', current_period_end: '2026-12-13T00:00:00.000Z' }, now), false);
  assert.equal(hasMaxProAccess({ plan_code: 'pro', subscription_status: 'active', current_period_end: '2026-12-11T00:00:00.000Z' }, now), false);
  assert.equal(hasMaxProAccess({ plan_code: 'free', subscription_status: 'active' }, now), false);
  assert.equal(hasMaxProAccess({ plan_code: 'pro', subscription_status: 'active' }, now), false);
});

test('MAX subscription endpoint returns private account entitlement and configured product price', async () => {
  const fx = fixture(null);
  await withServer(fx, async (base) => {
    const response = await fetch(base, { headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.subscription.planCode, 'free');
    assert.equal(body.billingAvailable, false);
    assert.equal(body.product.priceMinor, null);
    assert.equal(body.product.currency, null);
  });
});

test('MAX checkout fails closed when no billing provider is configured', async () => {
  const fx = fixture(null);
  await withServer(fx, async (base) => {
    const response = await fetch(base + '/checkout', {
      method: 'POST',
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'MAX_BILLING_NOT_CONFIGURED');
  });
});

test('MAX checkout stays disabled until both amount and currency are configured', async () => {
  const fx = fixture(null, { async createCheckoutSession() { throw new Error('Checkout must remain disabled'); } }, 199, null);
  await withServer(fx, async (base) => {
    const status = await fetch(base, { headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret } });
    const body = await status.json();
    assert.equal(body.billingAvailable, false);
    assert.equal(body.product.priceMinor, 199);
    assert.equal(body.product.currency, null);
    const checkout = await fetch(base + '/checkout', {
      method: 'POST',
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(checkout.status, 503);
    assert.equal((await checkout.json()).error.code, 'MAX_BILLING_NOT_CONFIGURED');
  });
});

test('MAX checkout delegates only server-authenticated account and fixed product details', async () => {
  let received;
  const fx = fixture(null, { async createCheckoutSession(input) { received = input; return { url: 'https://billing.example/checkout/session' }; } }, 199, 'USD');
  await withServer(fx, async (base) => {
    const response = await fetch(base + '/checkout', {
      method: 'POST',
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ planCode: 'ultimate', amountMinor: 1 })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).checkoutUrl, 'https://billing.example/checkout/session');
    assert.equal(received.userId, fx.userId);
    assert.equal(received.planCode, 'pro');
    assert.equal(received.amountMinor, 199);
    assert.equal(received.interval, 'month');
  });
});
