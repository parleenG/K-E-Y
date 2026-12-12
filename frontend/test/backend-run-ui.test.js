import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');

test('orchestration persists one backend run with an idempotency key',()=>{
  assert.match(app,/fetch\('\/api\/v1\/runs',\s*\{\s*method: 'POST'/);
  assert.match(app,/Idempotency-Key/);
  assert.match(app,/tasks: backendTasks/);
  assert.match(app,/concurrency: maxConcurrency/);
  assert.doesNotMatch(app,/syncRunToBackend/);
});

test('orchestration monitors authoritative backend run state and task events',()=>{
  assert.match(app,/\/api\/v1\/runs\/\$\{encodeURIComponent\(backendRunId\)\}\?workspaceId=/);
  assert.match(app,/new EventSource\(/);
  assert.match(app,/addEventListener\('run_event'/);
  assert.match(app,/snapshot\.run\.status/);
});

test('final synthesis is a real dependency-gated backend task',()=>{
  assert.match(app,/key: 'final_synthesis'/);
  assert.match(app,/dependsOn: routedTasks\.map\(\(task\) => task\.id\)/);
  assert.match(app,/latestSnapshot\.finalOutput/);
});

test('run cancellation targets the persisted backend run and workspace',()=>{
  assert.match(app,/const existingRun = runs\.find\(\(run\) => run\.id === runId\)/);
  assert.match(app,/const backendRunId = existingRun\?\.backendRunId/);
  assert.match(app,/body: JSON\.stringify\(\{ workspaceId \}\)/);
});

test('run creation and hydration preserve the active persisted project association',()=>{
  assert.ok(app.includes("projectId: /^[0-9a-f-]{36}$/i.test(activeProjectId || '') ? activeProjectId : null"));
  assert.ok(app.includes("projectId: summary.projectId || existing?.projectId || null"));
});

test('specialist tasks receive compact task-relevant project memory packages',()=>{
  assert.match(app,/selectRelevantProjectMemories\(projectMemories, \{/);
  assert.match(app,/maxItems: 4/);
  assert.match(app,/maxChars: 4200/);
  assert.match(app,/memoryContextMeta:/);
});

test('build artifacts are created and hydrated with their persisted project association',()=>{
  assert.ok(app.includes("projectId: /^[0-9a-f-]{36}$/i.test(activeProjectId || '') ? activeProjectId : null"));
  assert.ok(app.includes("projectId: build.projectId || activeProjectId"));
  assert.ok(app.includes("projectId: saved.build.projectId || activeProjectId"));
  assert.ok(app.includes("title: extractedBuild.title"));
});


test('completed-run activity reports the actual verification outcome',()=>{
  assert.match(app,/const verificationStatus = latestSnapshot\.result\?\.verificationStatus \|\| 'not_run'/);
  assert.match(app,/structural checks passed; semantic review not performed/);
  assert.match(app,/verification found issues; not verified/);
  assert.match(app,/verification unavailable; not verified/);
  assert.doesNotMatch(app,/independent verification pending/);
});
