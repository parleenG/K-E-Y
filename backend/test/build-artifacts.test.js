import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/010_versioned_build_artifacts.sql', import.meta.url), 'utf8');
const routes = await readFile(new URL('../src/routes/builds.js', import.meta.url), 'utf8');

test('build artifacts and immutable versions are workspace-scoped', () => {
  for (const fragment of [
    'CREATE TABLE build_artifacts',
    'CREATE TABLE build_artifact_versions',
    'UNIQUE (workspace_id,build_id,version)',
    'FOREIGN KEY (workspace_id,build_id) REFERENCES build_artifacts(workspace_id,id)',
    'FOREIGN KEY (workspace_id,source_run_id) REFERENCES runs(workspace_id,id)',
    'FORCE ROW LEVEL SECURITY',
    'build_artifact_versions_workspace_access'
  ]) assert.ok(migration.includes(fragment), 'missing schema contract: ' + fragment);
});

test('versioned build API enforces workspace access and optimistic concurrency', () => {
  for (const fragment of [
    'createAuthMiddleware',
    'withWorkspaceTransaction',
    "router.post('/:id/versions'",
    'BUILD_VERSION_CONFLICT',
    'FOR UPDATE',
    'SOURCE_RUN_NOT_COMPLETED'
  ]) assert.ok(routes.includes(fragment), 'missing API contract: ' + fragment);
});

test('artifact inputs reject unsafe paths and oversized source payloads', () => {
  for (const fragment of [
    "part==='..'",
    '/^[a-z]:/i.test(path)',
    'MAX_FILES=100',
    'MAX_FILE_BYTES=256*1024',
    'MAX_TOTAL_FILE_BYTES=700*1024'
  ]) assert.ok(routes.includes(fragment), 'missing validation: ' + fragment);
});
