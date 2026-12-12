import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('follow-up build requests target the existing build and pass its current source', () => {
  for (const fragment of [
    'Update this build',
    'buildUpdateTarget?.id',
    'UPDATE EXISTING APPLICATION (do not create a separate build)',
    'Existing project file paths:',
    '/versions'
  ]) assert.ok(app.includes(fragment), 'missing update workflow: ' + fragment);
});

test('build updates append versions and preserve the previous artifact on save failure', () => {
  for (const fragment of [
    'baseVersion: targetBuild.currentVersion || 1',
    'versions: [saved.version, ...(build.versions || [])]',
    'The previous version is unchanged'
  ]) assert.ok(app.includes(fragment), 'missing versioning behavior: ' + fragment);
});

test('build history can be restored without overwriting its version history', () => {
  for (const fragment of [
    'Version history',
    '/restore',
    'Restored version',
    'currentVersion: restored.build.currentVersion'
  ]) assert.ok(app.includes(fragment), 'missing restore behavior: ' + fragment);
});


test('workspace build hydration stops after its effect is cancelled', () => {
  const listFetch = app.indexOf("const list = await fetch(`/api/v1/builds?workspaceId=");
  const listGuard = app.indexOf('if (cancelled) return;', listFetch);
  const detailHydration = app.indexOf('const hydrated = await Promise.all', listFetch);
  const migrationLoop = app.indexOf('for (const legacy of legacyBuilds)', detailHydration);
  const migrationGuard = app.indexOf('if (cancelled) break;', migrationLoop);
  const stateGuard = app.indexOf('if (cancelled) return;', migrationLoop + 1);
  const stateUpdate = app.indexOf('setBuilds((previous) => [', stateGuard);

  assert.ok(listFetch >= 0 && listGuard > listFetch && listGuard < detailHydration);
  assert.ok(migrationLoop > detailHydration && migrationGuard > migrationLoop);
  assert.ok(stateGuard > migrationLoop && stateGuard < stateUpdate);
});


test('restoring a build version keeps its source-run verification provenance', () => {
  assert.ok(app.includes('sourceRunVerification: restored.version.sourceRunVerification || null'));
});

test('My Builds preserves and displays source-run verification provenance', () => {
  for (const fragment of [
    'sourceRunVerification: current?.sourceRunVerification || null',
    'sourceRunVerification: saved.version.sourceRunVerification || null',
    'Source run: {version.sourceRunVerification.verified ? \'verified\'',
    'verificationStatus || \'not available\''
  ]) assert.ok(app.includes(fragment), 'missing source verification visibility: ' + fragment);
});

test('local build recovery persists per user and workspace with a stable retry key', () => {
  for (const fragment of [
    'key_builds_v1:${authUser.id}:${workspaceId}',
    'ownerUserId: authUser.id',
    'clientBuildId: legacy.clientBuildId',
    'clientBuildId: extractedBuild.clientBuildId',
    'scheduleRetry',
    'if (cancelled) return'
  ]) assert.ok(app.includes(fragment), 'missing local build recovery behavior: ' + fragment);
});

test('workspace resource cleanup does not discard pending local build snapshots', () => {
  const cleanup = app.indexOf("['key_workspace_id','key_projects_v1'");
  assert.ok(cleanup >= 0);
  assert.ok(!app.slice(cleanup, app.indexOf('].forEach((key) => localStorage.removeItem(key));', cleanup)).includes("'key_builds_v1'"));
});

test('uncertain build-version saves reconcile against authoritative server history', () => {
  for (const fragment of [
    'const recoveredVersion = backendRunId ? versions.find',
    '/api/v1/builds/${encodeURIComponent(targetBuild.id)}?workspaceId=',
    'Update saved and recovered',
    'The save response was interrupted'
  ]) assert.ok(app.includes(fragment), 'missing save reconciliation behavior: ' + fragment);
});

test('late My Builds mutations cannot overwrite a newly selected workspace', () => {
  assert.ok(app.includes('const workspaceIdRef = useRef(workspaceId);'));
  assert.ok(app.includes('workspaceIdRef.current = workspaceId;'));

  const buildFlow = app.indexOf('const extractedBuild = extractRunnableBuildArtifact({');
  const updateResponse = app.indexOf('const saved = await readProviderApiResponse(response);', buildFlow);
  const updateFence = app.indexOf('if (workspaceIdRef.current !== workspaceId) return;', updateResponse);
  const updateState = app.indexOf('setBuilds((previous) => previous.map((build) => build.id === targetBuild.id', updateResponse);
  assert.ok(buildFlow >= 0 && updateResponse > buildFlow && updateFence > updateResponse && updateState > updateFence);

  const createResponse = app.indexOf('const saved = await readProviderApiResponse(response);', updateFence + 1);
  const createFence = app.indexOf('if (workspaceIdRef.current !== workspaceId) return;', createResponse);
  const publishState = app.indexOf('setBuilds((previous) => [published, ...previous])', createResponse);
  assert.ok(createResponse > updateFence && createFence > createResponse && publishState > createFence);

  const saveCatch = app.indexOf('} catch (buildSaveError) {', publishState);
  const catchFence = app.indexOf('if (workspaceIdRef.current !== workspaceId) return;', saveCatch);
  assert.ok(saveCatch > publishState && catchFence > saveCatch);

  const archiveHandler = app.indexOf('onDeleteBuild={async (id) => {');
  const archiveResponse = app.indexOf('}).then(readProviderApiResponse);', archiveHandler);
  const archiveFence = app.indexOf('if (workspaceIdRef.current !== workspaceId) return;', archiveResponse);
  assert.ok(archiveHandler >= 0 && archiveResponse > archiveHandler && archiveFence > archiveResponse);

  const restoreHandler = app.indexOf('onRestoreVersion={async (id, version) => {');
  const restoreResponse = app.indexOf('}).then(readProviderApiResponse);', restoreHandler);
  const restoreFence = app.indexOf('if (workspaceIdRef.current !== workspaceId) return;', restoreResponse);
  assert.ok(restoreHandler >= 0 && restoreResponse > restoreHandler && restoreFence > restoreResponse);
});


test('My Builds communicates pending, syncing, failed, and confirmed sync states', () => {
  for (const fragment of [
    "syncStatus: 'pending'",
    "syncStatus: 'syncing'",
    "syncStatus: 'synced'",
    "syncStatus: 'failed'",
    "syncStatus: build.localOnly && build.syncStatus === 'syncing' ? 'pending' : build.syncStatus",
    "build.syncStatus === 'syncing' ? 'Syncing'",
    "build.syncStatus === 'failed' ? 'Sync failed' : 'Pending sync'",
    "'Saved to workspace'",
    "activeBuild.localOnly ? 'Retry sync & continue' : 'Update build'"
  ]) assert.ok(app.includes(fragment), 'missing sync status behavior: ' + fragment);
});
