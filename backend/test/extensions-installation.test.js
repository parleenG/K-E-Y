import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createExtensionsRouter, parseSkillManifest } from '../src/routes/extensions.js';

const commitSha = 'a'.repeat(40);
const skillContent = [
  '---',
  'name: code-review',
  'description: Reviews code for correctness, security, and maintainability.',
  '---',
  '',
  '# Code review',
  'Review the requested change. Never claim tests ran unless evidence is provided.',
  ''
].join('\n');
const manifestSha256 = createHash('sha256').update(skillContent).digest('hex');
const workspaceId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function createGitHubFetch() {
  const calls = [];
  const fetchImpl = async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.pathname === '/repos/acme/skills') {
      return jsonResponse({
        default_branch: 'main',
        private: false,
        archived: false,
        disabled: false,
        license: { spdx_id: 'MIT', name: 'MIT License' }
      });
    }
    if (url.pathname === '/repos/acme/skills/commits/main') {
      return jsonResponse({ sha: commitSha });
    }
    if (url.pathname === '/repos/acme/skills/git/trees/' + commitSha) {
      return jsonResponse({
        truncated: false,
        tree: [
          { path: 'skills/code-review/SKILL.md', type: 'blob', size: Buffer.byteLength(skillContent) },
          { path: 'README.md', type: 'blob', size: 100 }
        ]
      });
    }
    if (url.pathname.endsWith('/contents/skills/code-review/SKILL.md')) {
      return jsonResponse({
        type: 'file',
        encoding: 'base64',
        size: Buffer.byteLength(skillContent),
        content: Buffer.from(skillContent).toString('base64')
      });
    }
    return jsonResponse({ message: 'Not Found' }, 404);
  };
  return { fetchImpl, calls };
}

async function withApi(t, options = {}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1/extensions', createExtensionsRouter({
    fetchImpl: options.fetchImpl || createGitHubFetch().fetchImpl,
    databaseContext: options.databaseContext || {
      withWorkspaceTransaction: async (_user, _workspace, operation) => operation({
        query: async () => ({ rows: [], rowCount: 0 })
      }, { role: options.role || 'owner' })
    },
    authMiddleware: options.authMiddleware || ((req, _res, next) => {
      req.auth = { userId, user: { id: userId }, workspaces: [{ id: workspaceId }] };
      next();
    })
  }));
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('Agent Skill manifest parser enforces required frontmatter and directory identity', () => {
  const parsed = parseSkillManifest(skillContent, 'skills/code-review/SKILL.md');
  assert.equal(parsed.name, 'code-review');
  assert.match(parsed.description, /correctness/);
  assert.throws(
    () => parseSkillManifest(skillContent, 'skills/another-name/SKILL.md'),
    (error) => error.code === 'SKILL_NAME_PATH_MISMATCH'
  );
  assert.throws(
    () => parseSkillManifest('# Missing frontmatter', 'skills/missing/SKILL.md'),
    (error) => error.code === 'INVALID_SKILL_MANIFEST'
  );
});

test('GitHub skill inspection pins the commit and returns verified manifest metadata', async (t) => {
  const { fetchImpl, calls } = createGitHubFetch();
  const base = await withApi(t, { fetchImpl });
  const response = await fetch(base + '/api/v1/extensions/github/acme/skills/skills');
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.repository, 'acme/skills');
  assert.equal(body.commitSha, commitSha);
  assert.equal(body.skills.length, 1);
  assert.equal(body.skills[0].name, 'code-review');
  assert.equal(body.skills[0].manifestSha256, manifestSha256);
  assert.ok(calls.some((url) => url.pathname.includes('/git/trees/' + commitSha)));
});

test('saving a skill requires explicit confirmation and persists only the pinned manifest', async (t) => {
  const { fetchImpl } = createGitHubFetch();
  const statements = [];
  const saved = {
    id: '00000000-0000-4000-8000-000000000003',
    extension_type: 'agent_skill',
    name: 'code-review',
    status: 'saved',
    repository_full_name: 'acme/skills',
    commit_sha: commitSha,
    manifest_sha256: manifestSha256
  };
  const databaseContext = {
    withWorkspaceTransaction: async (_user, _workspace, operation) => operation({
      query: async (sql, values) => {
        statements.push({ sql, values });
        if (sql.includes('INSERT INTO public.workspace_extensions')) return { rows: [saved], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      }
    }, { role: 'owner' })
  };
  const base = await withApi(t, { fetchImpl, databaseContext });
  const payload = {
    workspaceId,
    repositoryFullName: 'acme/skills',
    commitSha,
    skillPath: 'skills/code-review/SKILL.md',
    manifestSha256,
    confirmed: true
  };
  const response = await fetch(base + '/api/v1/extensions/skills/install', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.extension.name, 'code-review');
  assert.equal(body.extension.status, 'saved');
  assert.ok(statements.some((entry) => entry.sql.includes('INSERT INTO public.workspace_extensions')));
  assert.ok(statements.some((entry) => entry.sql.includes('INSERT INTO public.workspace_extension_events')));
  assert.equal(JSON.stringify(statements).includes('apiKey'), false);
});

test('skill installation rejects missing confirmation before fetching or writing', async (t) => {
  let fetchCalls = 0;
  let databaseCalls = 0;
  const base = await withApi(t, {
    fetchImpl: async () => { fetchCalls += 1; return jsonResponse({}); },
    databaseContext: {
      withWorkspaceTransaction: async () => { databaseCalls += 1; return null; }
    }
  });
  const response = await fetch(base + '/api/v1/extensions/skills/install', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId, repositoryFullName: 'acme/skills', confirmed: false })
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, 'INSTALL_CONFIRMATION_REQUIRED');
  assert.equal(fetchCalls, 0);
  assert.equal(databaseCalls, 0);
});

test('only workspace owners and admins can save or remove shared skills', async (t) => {
  const { fetchImpl } = createGitHubFetch();
  const base = await withApi(t, {
    fetchImpl,
    role: 'member',
    databaseContext: {
      withWorkspaceTransaction: async (_user, _workspace, operation) => operation({
        query: async () => { throw new Error('member must be rejected before database writes'); }
      }, { role: 'member' })
    }
  });
  const response = await fetch(base + '/api/v1/extensions/skills/install', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workspaceId,
      repositoryFullName: 'acme/skills',
      commitSha,
      skillPath: 'skills/code-review/SKILL.md',
      manifestSha256,
      confirmed: true
    })
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error.code, 'EXTENSION_ADMIN_REQUIRED');
});
