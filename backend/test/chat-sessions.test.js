import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { createChatSessionRouter } from '../src/routes/chat-sessions.js';

function fixture() {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const secret = 'chat-session-test-secret-12345678901234567890';
  const sessions = [];
  const runs = [{ workspace_id: workspaceId, chat_session_id: 'chat-test-1' }];
  const audit = [];
  const db = {
    async query(sql, values = []) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) {
        return { rowCount: 1, rows: [{ id: userId, email: 'user@key.test', display_name: 'KEY User', email_verified_at: null, age_attested_at: new Date(), created_at: new Date() }] };
      }
      if (sql.includes('SELECT w.id,w.name,m.role')) {
        return { rowCount: 1, rows: [{ id: workspaceId, name: 'Test Workspace', role: 'owner' }] };
      }
      if (sql.startsWith('UPDATE sessions')) return { rowCount: 1, rows: [] };
      if (sql.startsWith('SELECT id, workspace_id, project_id, title, created_at, updated_at FROM chat_sessions')) {
        const rows = sessions.filter((row) => row.workspace_id === values[0] && row.owner_user_id === values[1]).sort((a, b) => b.updated_at - a.updated_at);
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('INSERT INTO chat_sessions')) {
        const [id, workspace_id, project_id, owner_user_id, title, created_at, updated_at] = values;
        let row = sessions.find((item) => item.workspace_id === workspace_id && item.id === id);
        if (row && row.owner_user_id !== owner_user_id) return { rowCount: 0, rows: [] };
        if (row) {
          row.project_id = project_id;
          row.title = title;
          row.updated_at = new Date(Math.max(row.updated_at.getTime(), updated_at.getTime()));
        } else {
          row = { id, workspace_id, project_id, owner_user_id, title, created_at, updated_at };
          sessions.push(row);
        }
        return { rowCount: 1, rows: [row] };
      }
      if (sql.startsWith('UPDATE chat_sessions SET title=COALESCE')) {
        const row = sessions.find((item) => item.workspace_id === values[0] && item.owner_user_id === values[1] && item.id === values[2]);
        if (!row) return { rowCount: 0, rows: [] };
        if (values[3] !== null) row.title = values[3];
        row.updated_at = new Date();
        return { rowCount: 1, rows: [row] };
      }
      if (sql.includes('SELECT id FROM chat_sessions') && sql.includes('FOR UPDATE')) {
        const row = sessions.find((item) => item.workspace_id === values[0] && item.owner_user_id === values[1] && item.id === values[2]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (sql.startsWith('UPDATE runs SET chat_session_id=NULL')) {
        for (const run of runs) if (run.workspace_id === values[0] && run.chat_session_id === values[1]) run.chat_session_id = null;
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith('DELETE FROM chat_sessions')) {
        const index = sessions.findIndex((item) => item.workspace_id === values[0] && item.owner_user_id === values[1] && item.id === values[2]);
        if (index < 0) return { rowCount: 0, rows: [] };
        const [row] = sessions.splice(index, 1);
        return { rowCount: 1, rows: [row] };
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        audit.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected SQL in chat session test: ' + sql);
    }
  };
  const databaseContext = {
    async withUserTransaction(id, operation) {
      assert.equal(id, userId);
      return operation(db);
    },
    async withWorkspaceTransaction(id, wid, operation) {
      assert.equal(id, userId);
      assert.equal(wid, workspaceId);
      return operation(db, { role: 'owner' });
    }
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/chat-sessions', createChatSessionRouter({ databaseContext }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }));
  return { app, userId, workspaceId, secret, sessions, runs, audit };
}

async function withServer(fx, callback) {
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try { return await callback('http://127.0.0.1:' + server.address().port + '/api/v1/chat-sessions'); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('chat sessions persist, update, list and delete with workspace scope', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify({
      workspaceId: fx.workspaceId, id: 'chat-test-1', title: 'First chat', createdAt: new Date().toISOString()
    }) });
    assert.equal(created.status, 201);
    assert.equal((await created.json()).session.id, 'chat-test-1');

    const listed = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal(listed.status, 200);
    assert.equal((await listed.json()).sessions.length, 1);

    const updated = await fetch(base + '/chat-test-1', { method: 'PATCH', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, title: 'Updated chat' }) });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).session.title, 'Updated chat');

    const deleted = await fetch(base + '/chat-test-1?workspaceId=' + fx.workspaceId, { method: 'DELETE', headers });
    assert.equal(deleted.status, 200);
    assert.equal(fx.sessions.length, 0);
    assert.equal(fx.runs[0].chat_session_id, null);
    assert.equal(fx.audit.length, 1);
  });
});

test('chat session API rejects unauthenticated access and malformed IDs', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const unauthenticated = await fetch(base + '?workspaceId=' + fx.workspaceId);
    assert.equal(unauthenticated.status, 401);
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const malformed = await fetch(base + '/bad%2Fid', { method: 'PATCH', headers, body: JSON.stringify({ workspaceId: fx.workspaceId }) });
    assert.equal(malformed.status, 400);
  });
});
