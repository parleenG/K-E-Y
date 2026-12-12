import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createMaxChatRouter } from '../src/routes/max-chat.js';

function fixture(inferenceAdapter = null) {
  const userId = randomUUID(), secret = 'A'.repeat(64);
  const db = {
    async query(sql) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) return { rowCount: 1, rows: [{ id: userId, email: 'max-chat@key.test', display_name: 'MAX User', email_verified_at: null, age_attested_at: new Date(), created_at: new Date() }] };
      if (sql.startsWith('UPDATE sessions')) return { rowCount: 1, rows: [] };
      if (sql.includes('SELECT w.id,w.name,m.role')) return { rowCount: 1, rows: [{ id: randomUUID(), name: 'Workspace', role: 'owner' }] };
      throw new Error('Unexpected SQL in MAX chat test: ' + sql);
    }
  };
  const databaseContext = { async withUserTransaction(id, operation) { assert.equal(id, userId); return operation(db); } };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/max/chat', createMaxChatRouter({ databaseContext, inferenceAdapter }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }));
  return { app, userId, secret };
}

async function withServer(fx, callback) {
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try { return await callback('http://127.0.0.1:' + server.address().port + '/api/v1/max/chat'); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('MAX chat uses managed inference and does not forward client provider credentials', async () => {
  let received;
  const fx = fixture({ configured: true, async generate(input) { received = input; return { text: 'Hello from MAX', model: 'managed-small' }; } });
  await withServer(fx, async (base) => {
    const response = await fetch(base, {
      method: 'POST',
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }], providerKey: 'client-secret', provider: 'user-provider' })
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reply, 'Hello from MAX');
    assert.equal(body.inference, 'key-managed');
    assert.deepEqual(received, { messages: [{ role: 'user', content: 'Hello' }] });
  });
});

test('MAX chat reports an unavailable managed engine without falling back to user BYOK', async () => {
  const fx = fixture(null);
  await withServer(fx, async (base) => {
    const response = await fetch(base, {
      method: 'POST',
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Explain K.E.Y.' }] })
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'MAX_INFERENCE_NOT_CONFIGURED');
  });
});
