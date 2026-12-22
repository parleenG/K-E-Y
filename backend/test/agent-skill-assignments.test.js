import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createExtensionsRouter } from '../src/routes/extensions.js';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const agentId = '00000000-0000-4000-8000-000000000003';
const extensionId = '00000000-0000-4000-8000-000000000004';
const assignmentId = '00000000-0000-4000-8000-000000000005';
const skill = {
  id: extensionId,
  name: 'code-review',
  description: 'Reviews code safely.',
  manifest_content: '---\nname: code-review\ndescription: Reviews code safely.\n---\nReview changes carefully.',
  status: 'saved'
};

async function withApi(t, { query, role = 'owner' }) {
  const app = express();
  app.use(express.json());
  const databaseContext = {
    withWorkspaceTransaction: async (_userId, _workspaceId, operation) => operation(
      { query },
      { role }
    )
  };
  app.use('/api/v1/extensions', createExtensionsRouter({
    databaseContext,
    authMiddleware: (req, _res, next) => {
      req.auth = { userId, user: { id: userId } };
      next();
    }
  }));
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('workspace admin can assign a saved skill to an agent and an audit event is written', async (t) => {
  const statements = [];
  const base = await withApi(t, {
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (sql.includes('FROM public.agents')) return { rows: [{ id: agentId, name: 'Security Auditor', status: 'idle' }], rowCount: 1 };
      if (sql.includes('FROM public.workspace_extensions')) return { rows: [skill], rowCount: 1 };
      if (sql.includes('COUNT(*)::int AS count')) return { rows: [{ count: 0, bytes: 0 }], rowCount: 1 };
      if (sql.includes('INSERT INTO public.agent_skill_assignments')) {
        return { rows: [{ id: assignmentId, workspace_id: workspaceId, agent_id: agentId, extension_id: extensionId, status: 'active' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  });
  const response = await fetch(base + '/api/v1/extensions/agents/' + agentId + '/skills', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, extensionId, confirmed: true })
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.assignment.status, 'active');
  assert.equal(body.assignment.agentName, 'Security Auditor');
  assert.equal(body.assignment.skillName, 'code-review');
  assert.ok(statements.some((entry) => entry.sql.includes('INSERT INTO public.agent_skill_assignments')));
  assert.ok(statements.some((entry) => entry.sql.includes('INSERT INTO public.workspace_extension_events')));
  assert.equal(JSON.stringify(body).includes(skill.manifest_content), false);
});

test('workspace members cannot assign shared skills', async (t) => {
  let queries = 0;
  const base = await withApi(t, {
    role: 'member',
    query: async () => { queries += 1; throw new Error('member must be rejected before SQL'); }
  });
  const response = await fetch(base + '/api/v1/extensions/agents/' + agentId + '/skills', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, extensionId, confirmed: true })
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error.code, 'EXTENSION_ADMIN_REQUIRED');
  assert.equal(queries, 0);
});

test('assignment enforces the three-skill per-agent limit', async (t) => {
  let inserted = false;
  const base = await withApi(t, {
    query: async (sql) => {
      if (sql.includes('FROM public.agents')) return { rows: [{ id: agentId, name: 'Security Auditor', status: 'idle' }], rowCount: 1 };
      if (sql.includes('FROM public.workspace_extensions')) return { rows: [skill], rowCount: 1 };
      if (sql.includes('COUNT(*)::int AS count')) return { rows: [{ count: 3, bytes: 12000 }], rowCount: 1 };
      if (sql.includes('INSERT INTO public.agent_skill_assignments')) inserted = true;
      return { rows: [], rowCount: 1 };
    }
  });
  const response = await fetch(base + '/api/v1/extensions/agents/' + agentId + '/skills', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, extensionId, confirmed: true })
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.equal(body.error.code, 'AGENT_SKILL_LIMIT_REACHED');
  assert.equal(inserted, false);
});

test('workspace admin can unassign a skill with explicit confirmation', async (t) => {
  const statements = [];
  const base = await withApi(t, {
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (sql.includes('UPDATE public.agent_skill_assignments')) {
        return { rows: [{ id: assignmentId, agent_id: agentId, extension_id: extensionId, status: 'removed' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  });
  const response = await fetch(base + '/api/v1/extensions/agents/' + agentId + '/skills/' + extensionId, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, confirmed: true })
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.assignment.status, 'removed');
  assert.ok(statements.some((entry) => entry.sql.includes('skill_unassigned')));
});

test('removing a saved skill revokes every active agent assignment', async (t) => {
  const statements = [];
  const base = await withApi(t, {
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (sql.includes('UPDATE public.workspace_extensions')) {
        return { rows: [{ id: extensionId, name: skill.name, repository_full_name: 'acme/skills', status: 'removed' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE public.agent_skill_assignments')) {
        return { rows: [{ agent_id: agentId }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  });
  const response = await fetch(base + '/api/v1/extensions/installed/' + extensionId, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, confirmed: true })
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.extension.status, 'removed');
  assert.ok(statements.some((entry) => entry.sql.includes("UPDATE public.agent_skill_assignments SET status='removed'")));
  assert.ok(statements.some((entry) => entry.sql.includes("'skill_unassigned'")));
});
