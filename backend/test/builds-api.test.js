import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { createBuildRouter } from '../src/routes/builds.js';

function fixture() {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const projectId = randomUUID();
  const sourceRunId = randomUUID();
  const secret = 'A'.repeat(64);
  const tokenHash = createHash('sha256').update(secret, 'utf8').digest();
  const builds = new Map();
  const versions = new Map();
  const now = () => new Date();
  let runResult = { verified: true, verificationStatus: 'verified', verification: { semanticVerification: 'passed', verifiedAt: now().toISOString() } };
  let runProjectId = projectId;

  const db = {
    async query(sql, values = []) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) {
        const validSession = Buffer.isBuffer(values[1]) && values[1].equals(tokenHash);
        return { rowCount: validSession ? 1 : 0, rows: validSession ? [{ id: userId, email: 'user@key.test', display_name: 'KEY User', email_verified_at: null, age_attested_at: now(), created_at: now() }] : [] };
      }
      if (sql.includes('SELECT w.id,w.name,m.role')) {
        return { rowCount: 1, rows: [{ id: workspaceId, name: 'Test Workspace', role: 'owner' }] };
      }
      if (sql.startsWith('UPDATE sessions')) return { rowCount: Buffer.isBuffer(values[1]) && values[1].equals(tokenHash) ? 1 : 0, rows: [] };
      if (sql.startsWith('SELECT id FROM projects')) {
        return { rowCount: values[1] === projectId ? 1 : 0, rows: values[1] === projectId ? [{ id: projectId }] : [] };
      }
      if (sql.startsWith('SELECT id,result,project_id FROM runs')) {
        const found = values[1] === sourceRunId && runStatus === 'completed';
        return { rowCount: found ? 1 : 0, rows: found ? [{ id: sourceRunId, result: runResult, project_id: runProjectId }] : [] };
      }
      if (sql.startsWith('INSERT INTO build_artifacts')) {
        const [id, workspace, project, creator, title, objective] = values;
        if (builds.has(id)) return { rowCount: 0, rows: [] };
        const row = { id, workspace_id: workspace, project_id: project, created_by: creator, title, objective, current_version: 1, status: 'active', created_at: now(), updated_at: now() };
        builds.set(id, row);
        return { rowCount: 1, rows: [row] };
      }
      if (sql.startsWith('SELECT id,workspace_id,project_id,created_by,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE id=$1')) {
        const row = builds.get(values[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (sql.startsWith('SELECT v.*,r.result AS source_run_result FROM build_artifact_versions') && sql.includes('v.source_run_id=$3')) {
        const row = (versions.get(values[1]) || []).slice().reverse().find((item) => item.source_run_id === values[2]);
        return { rowCount: row ? 1 : 0, rows: row ? [{ ...row, source_run_result: row.source_run_id ? runResult : null }] : [] };
      }
      if (sql.startsWith('SELECT v.*,r.result AS source_run_result FROM build_artifact_versions') && sql.includes('v.version=1')) {
        const row = (versions.get(values[1]) || []).find((item) => item.version === 1);
        return { rowCount: row ? 1 : 0, rows: row ? [{ ...row, source_run_result: row.source_run_id ? runResult : null }] : [] };
      }
      if (sql.startsWith('INSERT INTO build_artifact_versions')) {
        const [id, workspace, buildId, version, sourceRun, creator, changeRequest, changeSummary, language, htmlDoc, sourceFiles] = values;
        const row = { id, workspace_id: workspace, build_id: buildId, version, source_run_id: sourceRun, created_by: creator, change_request: changeRequest, change_summary: changeSummary, language, html_doc: htmlDoc, source_files: JSON.parse(sourceFiles), created_at: now() };
        versions.set(buildId, [...(versions.get(buildId) || []), row]);
        return { rowCount: 1, rows: [row] };
      }
      if (sql.startsWith('SELECT id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND status=$2')) {
        return { rowCount: [...builds.values()].filter((row) => row.workspace_id === values[0] && row.status === values[1]).length,
          rows: [...builds.values()].filter((row) => row.workspace_id === values[0] && row.status === values[1]) };
      }
      if (sql.startsWith('SELECT id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3')) {
        const row = builds.get(values[1]);
        return { rowCount: row && row.workspace_id === values[0] && row.status === values[2] ? 1 : 0, rows: row && row.workspace_id === values[0] && row.status === values[2] ? [row] : [] };
      }
      if (sql.startsWith('SELECT id,workspace_id,project_id,title,objective,created_by,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3 FOR UPDATE')) {
        const row = builds.get(values[1]);
        return { rowCount: row && row.workspace_id === values[0] && row.status === 'active' ? 1 : 0, rows: row && row.workspace_id === values[0] && row.status === 'active' ? [row] : [] };
      }
      if (sql.startsWith('SELECT id,created_by FROM build_artifacts')) {
        const row = builds.get(values[1]);
        return { rowCount: row && row.workspace_id === values[0] && row.status === 'active' ? 1 : 0, rows: row && row.workspace_id === values[0] && row.status === 'active' ? [row] : [] };
      }
      if (sql.startsWith('SELECT v.id,v.build_id,v.version,v.source_run_id,v.change_request,v.change_summary,v.language,v.created_at,r.result AS source_run_result FROM build_artifact_versions')) {
        const rows = (versions.get(values[1]) || []).slice().sort((a, b) => b.version - a.version).slice(0, 50)
          .map((row) => ({ ...row, source_run_result: row.source_run_id ? runResult : null }));
        return { rowCount: rows.length, rows };
      }
      if (sql.startsWith('SELECT v.*,r.result AS source_run_result FROM build_artifact_versions')) {
        const row = (versions.get(values[1]) || []).find((item) => item.version === values[2]);
        return { rowCount: row ? 1 : 0, rows: row ? [{ ...row, source_run_result: row.source_run_id ? runResult : null }] : [] };
      }
      if (sql.startsWith('UPDATE build_artifacts SET current_version=$3')) {
        const row = builds.get(values[1]);
        if (!row || row.workspace_id !== values[0]) return { rowCount: 0, rows: [] };
        row.current_version = values[2];
        row.updated_at = now();
        return { rowCount: 1, rows: [row] };
      }
      if (sql.startsWith("UPDATE build_artifacts SET status='archived'")) {
        const row = builds.get(values[1]);
        if (row && row.workspace_id === values[0]) { row.status = 'archived'; row.updated_at = now(); }
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (sql.startsWith('INSERT INTO audit_logs')) return { rowCount: 1, rows: [] };
      throw new Error('Unexpected SQL in build API test: ' + sql);
    }
  };

  let runStatus = 'completed';
  let membershipRole = 'owner';
  const databaseContext = {
    async withUserTransaction(id, fn) { assert.equal(id, userId); return fn(db); },
    async withWorkspaceTransaction(id, workspace, fn) {
      assert.equal(id, userId);
      if (workspace !== workspaceId) {
        const error = new Error('The authenticated user does not have active access to this workspace.');
        error.status = 403;
        error.code = 'WORKSPACE_ACCESS_DENIED';
        throw error;
      }
      return fn(db, { role: membershipRole });
    }
  };
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/v1/builds', createBuildRouter({ databaseContext }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }));
  return { app, userId, workspaceId, projectId, sourceRunId, secret, builds, versions, setRunStatus(value) { runStatus = value; }, setRunResult(value) { runResult = value; }, setRunProjectId(value) { runProjectId = value; }, setMembershipRole(value) { membershipRole = value; } };
}

async function withServer(fx, callback) {
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try { return await callback('http://127.0.0.1:' + server.address().port + '/api/v1/builds'); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

function authHeaders(fx) {
  return { cookie: 'key_session=' + fx.userId + '.' + fx.secret, 'content-type': 'application/json' };
}

function artifact(overrides = {}) {
  return {
    workspaceId: overrides.workspaceId,
    projectId: overrides.projectId ?? null,
    sourceRunId: overrides.sourceRunId ?? null,
    title: 'Customer Portal',
    objective: 'Build a customer portal',
    language: 'multi-file',
    htmlDoc: '<!doctype html><html><body>Portal</body></html>',
    sourceFiles: [{ path: 'src/App.jsx', content: 'export default function App(){return null;}', language: 'jsx' }],
    ...overrides
  };
}

test('build API publishes completed-run artifacts and returns workspace-scoped source/version data', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId })) });
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.equal(body.build.currentVersion, 1);
    assert.equal(body.version.sourceRunId, fx.sourceRunId);
    assert.equal(body.version.sourceRunVerification.verified, true);
    assert.equal(body.version.sourceRunVerification.verificationStatus, 'verified');
    assert.equal(body.version.sourceRunVerification.semanticVerification, 'passed');
    assert.equal(body.version.sourceFiles[0].path, 'src/App.jsx');

    const listed = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal(listed.status, 200);
    assert.equal((await listed.json()).builds.length, 1);

    const detail = await fetch(base + '/' + body.build.id + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal(detail.status, 200);
    const saved = await detail.json();
    assert.equal(saved.currentVersion.htmlDoc, artifact({ workspaceId: fx.workspaceId }).htmlDoc);
    assert.equal(saved.versions.length, 1);
    assert.equal(saved.versions[0].changeSummary, 'Initial version');
    assert.equal(saved.versions[0].createdAt !== undefined, true);
    assert.equal(saved.versions[0].sourceRunVerification.verified, true);
    assert.equal(saved.currentVersion.sourceRunVerification.verificationStatus, 'verified');
  });
});

test('build API retries an uncertain initial publish without creating a duplicate artifact', async () => {
  const fx = fixture();
  const clientBuildId = randomUUID();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const request = artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId, clientBuildId });
    const first = await fetch(base, { method: 'POST', headers, body: JSON.stringify(request) });
    assert.equal(first.status, 201);
    const firstBody = await first.json();

    const update = await fetch(base + '/' + firstBody.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({
        ...artifact({ workspaceId: fx.workspaceId, sourceRunId: fx.sourceRunId }),
        baseVersion: 1,
        changeRequest: 'Add a settings panel',
        changeSummary: 'Added settings panel',
        htmlDoc: '<html><body>Version 2</body></html>'
      })
    });
    assert.equal(update.status, 201);
    const updatedBody = await update.json();

    const retry = await fetch(base, { method: 'POST', headers, body: JSON.stringify(request) });
    assert.equal(retry.status, 201);
    const retryBody = await retry.json();
    assert.equal(retryBody.build.id, firstBody.build.id);
    assert.equal(retryBody.version.id, updatedBody.version.id);
    assert.equal(retryBody.build.currentVersion, 2);
    assert.equal(fx.builds.size, 1);
    assert.equal(fx.versions.get(firstBody.build.id).length, 2);
  });
});

test('build API rejects reuse of a client build ID for different content', async () => {
  const fx = fixture();
  const clientBuildId = randomUUID();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const first = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, clientBuildId })) });
    assert.equal(first.status, 201);
    const conflicting = await fetch(base, {
      method: 'POST', headers,
      body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, clientBuildId, htmlDoc: '<html><body>Different</body></html>' }))
    });
    assert.equal(conflicting.status, 409);
    assert.equal((await conflicting.json()).error.code, 'BUILD_IDEMPOTENCY_CONFLICT');
    assert.equal(fx.builds.size, 1);
  });
});

test('build API preserves unverified source-run status without blocking a completed deliverable', async () => {
  const fx = fixture();
  fx.setRunResult({ verified: false, verificationStatus: 'model_review_unavailable', verification: { semanticVerification: 'unavailable' } });
  await withServer(fx, async (base) => {
    const created = await fetch(base, {
      method: 'POST',
      headers: authHeaders(fx),
      body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId }))
    });
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.equal(body.version.sourceRunVerification.verified, false);
    assert.equal(body.version.sourceRunVerification.verificationStatus, 'model_review_unavailable');
    assert.equal(body.version.sourceRunVerification.semanticVerification, 'unavailable');

    const detail = await fetch(base + '/' + body.build.id + '?workspaceId=' + fx.workspaceId, { headers: authHeaders(fx) });
    const saved = await detail.json();
    assert.equal(saved.currentVersion.sourceRunVerification.verified, false);
    assert.equal(saved.versions[0].sourceRunVerification.verificationStatus, 'model_review_unavailable');
  });
});

test('build API uses optimistic concurrency and restores by appending a new version', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId })) });
    const initial = await created.json();
    const updated = await fetch(base + '/' + initial.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({ ...artifact({ workspaceId: fx.workspaceId }), baseVersion: 1, changeRequest: 'Add settings page', changeSummary: 'Added settings', htmlDoc: '<html><body>Version 2</body></html>' })
    });
    assert.equal(updated.status, 201);
    assert.equal((await updated.json()).build.currentVersion, 2);

    const stale = await fetch(base + '/' + initial.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({ ...artifact({ workspaceId: fx.workspaceId }), baseVersion: 1, changeRequest: 'Stale update' })
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, 'BUILD_VERSION_CONFLICT');

    const restored = await fetch(base + '/' + initial.build.id + '/restore', {
      method: 'POST', headers,
      body: JSON.stringify({ workspaceId: fx.workspaceId, version: 1, baseVersion: 2 })
    });
    assert.equal(restored.status, 201);
    const restoredBody = await restored.json();
    assert.equal(restoredBody.build.currentVersion, 3);
    assert.match(restoredBody.version.changeSummary, /Restored from version 1/);
    assert.equal(restoredBody.version.htmlDoc, artifact({ workspaceId: fx.workspaceId }).htmlDoc);
    assert.equal(restoredBody.version.sourceRunId, fx.sourceRunId);
    assert.equal(restoredBody.version.sourceRunVerification.verified, true);
    assert.equal(restoredBody.version.sourceRunVerification.verificationStatus, 'verified');
  });
});

test('build version publish safely replays the same source run after an uncertain response', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const created = await fetch(base, {
      method: 'POST', headers,
      body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId }))
    });
    assert.equal(created.status, 201);
    const initial = await created.json();
    const updatePayload = {
      ...artifact({
        workspaceId: fx.workspaceId,
        projectId: fx.projectId,
        sourceRunId: fx.sourceRunId,
        htmlDoc: '<html><body>Version 2</body></html>'
      }),
      baseVersion: 1,
      changeRequest: 'Add a settings panel',
      changeSummary: 'Added settings panel'
    };

    const first = await fetch(base + '/' + initial.build.id + '/versions', {
      method: 'POST', headers, body: JSON.stringify(updatePayload)
    });
    assert.equal(first.status, 201);
    const firstBody = await first.json();

    const replay = await fetch(base + '/' + initial.build.id + '/versions', {
      method: 'POST', headers, body: JSON.stringify(updatePayload)
    });
    assert.equal(replay.status, 200);
    const replayBody = await replay.json();
    assert.equal(replayBody.build.currentVersion, 2);
    assert.equal(replayBody.version.id, firstBody.version.id);
    assert.equal(replayBody.version.htmlDoc, updatePayload.htmlDoc);
    assert.equal(fx.versions.get(initial.build.id).length, 2);

    const conflictingReplay = await fetch(base + '/' + initial.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({ ...updatePayload, htmlDoc: '<html><body>Different content</body></html>' })
    });
    assert.equal(conflictingReplay.status, 409);
    assert.equal((await conflictingReplay.json()).error.code, 'BUILD_VERSION_IDEMPOTENCY_CONFLICT');
    assert.equal(fx.versions.get(initial.build.id).length, 2);
  });
});

test('build API rejects source runs associated with a different project', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    fx.setRunProjectId(randomUUID());
    const created = await fetch(base, {
      method: 'POST', headers,
      body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId }))
    });
    assert.equal(created.status, 409);
    assert.equal((await created.json()).error.code, 'SOURCE_RUN_PROJECT_MISMATCH');

    fx.setRunProjectId(fx.projectId);
    const build = await fetch(base, {
      method: 'POST', headers,
      body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId }))
    });
    const saved = await build.json();
    fx.setRunProjectId(randomUUID());
    const update = await fetch(base + '/' + saved.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({
        ...artifact({ workspaceId: fx.workspaceId, projectId: fx.projectId, sourceRunId: fx.sourceRunId }),
        baseVersion: 1,
        changeRequest: 'Attach a run from another project'
      })
    });
    assert.equal(update.status, 409);
    assert.equal((await update.json()).error.code, 'SOURCE_RUN_PROJECT_MISMATCH');
  });
});

test('build API rejects incomplete source runs and unsafe project file paths', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    fx.setRunStatus('failed');
    const incomplete = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, sourceRunId: fx.sourceRunId })) });
    assert.equal(incomplete.status, 409);
    assert.equal((await incomplete.json()).error.code, 'SOURCE_RUN_NOT_COMPLETED');

    const unsafe = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId, sourceFiles: [{ path: '../escape.js', content: 'nope', language: 'js' }] })) });
    assert.equal(unsafe.status, 400);
    assert.equal((await unsafe.json()).error.code, 'INVALID_SOURCE_FILE');
  });
});

test('archiving a build removes it from the active workspace library', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId })) });
    const body = await created.json();
    const archived = await fetch(base + '/' + body.build.id, { method: 'DELETE', headers, body: JSON.stringify({ workspaceId: fx.workspaceId }) });
    assert.equal(archived.status, 204);
    const listed = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal((await listed.json()).builds.length, 0);
  });
});

test('build API blocks non-creators without workspace admin permissions', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = authHeaders(fx);
    const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify(artifact({ workspaceId: fx.workspaceId })) });
    const body = await created.json();
    fx.builds.get(body.build.id).created_by = randomUUID();
    fx.setMembershipRole('member');

    const update = await fetch(base + '/' + body.build.id + '/versions', {
      method: 'POST', headers,
      body: JSON.stringify({ ...artifact({ workspaceId: fx.workspaceId }), baseVersion: 1, changeRequest: 'Unauthorized change' })
    });
    assert.equal(update.status, 403);
    assert.equal((await update.json()).error.code, 'FORBIDDEN');

    const archive = await fetch(base + '/' + body.build.id, {
      method: 'DELETE', headers, body: JSON.stringify({ workspaceId: fx.workspaceId })
    });
    assert.equal(archive.status, 403);
    assert.equal((await archive.json()).error.code, 'FORBIDDEN');
  });
});


test('build API rejects anonymous and invalid session credentials', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const anonymous = await fetch(base + '?workspaceId=' + fx.workspaceId);
    assert.equal(anonymous.status, 401);

    const invalid = await fetch(base + '?workspaceId=' + fx.workspaceId, {
      headers: { cookie: 'key_session=' + fx.userId + '.' + 'B'.repeat(64) }
    });
    assert.equal(invalid.status, 401);
  });
});


test('build API denies access to another workspace before reading artifacts', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const foreignWorkspaceId = randomUUID();
    const response = await fetch(base + '?workspaceId=' + foreignWorkspaceId, {
      headers: { cookie: 'key_session=' + fx.userId + '.' + fx.secret }
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'WORKSPACE_ACCESS_DENIED');
  });
});
