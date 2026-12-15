import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createRunRouter } from '../src/routes/runs.js';

function fixture() {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const runId = randomUUID();
  const taskId = randomUUID();
  const secret = 'run-progress-test-secret-12345678901234567890';
  const createdAt = new Date('2026-12-14T12:00:00.000Z');
  const updatedAt = new Date('2026-12-14T12:03:00.000Z');
  const run = {
    id: runId, workspace_id: workspaceId, project_id: null, chat_session_id: 'chat-test',
    objective: 'Inspect live persisted run progress', status: 'running', result: null,
    created_at: createdAt, updated_at: updatedAt, started_at: createdAt, completed_at: null
  };
  const task = {
    id: taskId, task_key: 'T1', title: 'Inspect task', instructions: 'Run the assigned operation',
    status: 'running', assigned_agent_id: null, assigned_provider_connection_id: null,
    input: {}, result: null, attempt_count: 1, max_attempts: 2,
    created_at: createdAt, updated_at: updatedAt, dependencies: []
  };
  const event = {
    id: '42', task_id: taskId, event_type: 'task.started',
    message: 'Task started: Inspect task', created_at: updatedAt
  };
  const db = {
    async query(sql, values = []) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) return { rowCount: 1, rows: [{
        id: userId, email: 'user@key.test', display_name: 'KEY User',
        email_verified_at: null, age_attested_at: createdAt, created_at: createdAt
      }] };
      if (sql.includes('SELECT w.id,w.name,m.role')) return { rowCount: 1, rows: [{ id: workspaceId, name: 'Workspace', role: 'owner' }] };
      if (sql.startsWith('UPDATE sessions')) return { rowCount: 1, rows: [] };
      if (sql.startsWith('SELECT id,workspace_id,project_id,chat_session_id,objective,status,result')) {
        assert.deepEqual(values, [workspaceId, runId]);
        return { rowCount: 1, rows: [run] };
      }
      if (sql.includes('FROM run_tasks t LEFT JOIN run_task_dependencies')) {
        assert.match(sql, /t\.created_at,t\.updated_at/);
        assert.deepEqual(values, [workspaceId, runId]);
        return { rowCount: 1, rows: [task] };
      }
      if (sql.includes('FROM run_events WHERE')) {
        assert.match(sql, /ORDER BY id DESC LIMIT 50/);
        assert.deepEqual(values, [workspaceId, runId]);
        return { rowCount: 1, rows: [event] };
      }
      throw new Error('Unexpected SQL in run progress test: ' + sql);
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
  app.use('/api/v1/runs', createRunRouter({ databaseContext }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR' } }));
  return { app, userId, workspaceId, runId, secret, taskId, createdAt, updatedAt };
}

test('run detail returns tenant-scoped persisted activity and task timestamps', async () => {
  const fx = fixture();
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/v1/runs/${fx.runId}?workspaceId=${fx.workspaceId}`;
    const response = await fetch(url, { headers: { cookie: `key_session=${fx.userId}.${fx.secret}` } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.run.id, fx.runId);
    assert.equal(body.tasks[0].id, fx.taskId);
    assert.equal(body.tasks[0].created_at, fx.createdAt.toISOString());
    assert.equal(body.tasks[0].updated_at, fx.updatedAt.toISOString());
    assert.deepEqual(body.tasks[0].dependencies, []);
    assert.equal(body.events[0].event_type, 'task.started');
    assert.equal(body.events[0].message, 'Task started: Inspect task');
    assert.equal(body.events[0].created_at, fx.updatedAt.toISOString());
    assert.equal(Object.hasOwn(body.events[0], 'payload'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
