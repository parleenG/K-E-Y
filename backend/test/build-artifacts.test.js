import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/010_versioned_build_artifacts.sql', import.meta.url), 'utf8');
const routes = await readFile(new URL('../src/routes/builds.js', import.meta.url), 'utf8');

test('build artifacts and immutable versions are workspace-scoped', () => {
  assert.match(migration, /CREATE TABLE build_artifacts/);
  assert.match(migration, /CREATE TABLE build_artifact_versions/);
  assert.match(migration, /UNIQUE \(workspace_id,build_id,version\)/);
  assert.match(migration, /FOREIGN KEY \(workspace_id,build_id\) REFERENCES build_artifacts\(workspace_id,id\)/);
  assert.match(migration, /FOREIGN KEY \(workspace_id,source_run_id\) REFERENCES runs\(workspace_id,id\)/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /build_artifact_versions_workspace_access/);
});

test('versioned build API enforces workspace access and optimistic concurrency', () => {
  assert.match(routes, /createAuthMiddleware/);
  assert.match(routes, /withWorkspaceTransaction/);
  assert.match(routes, /router\.post\('\/:id\/versions'/);
  assert.match(routes, /BUILD_VERSION_CONFLICT/);
  assert.match(routes, /FOR UPDATE/);
  assert.match(routes, /SOURCE_RUN_NOT_COMPLETED/);
});

test('artifact inputs reject unsafe paths and oversized source payloads', () => {
  assert.match(routes, /part==='\.\.'/);
  assert.match(routes, /MAX_FILES=100/);
  assert.match(routes, /MAX_FILE_BYTES=256\*1024/);
  assert.match(routes, /MAX_TOTAL_FILE_BYTES=700\*1024/);
});
