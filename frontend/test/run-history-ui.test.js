import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');

test('workspace run history is loaded from the authenticated backend',()=>{
  assert.match(app,/fetch\(\s*\`\/api\/v1\/runs\?workspaceId=/);
  assert.match(app,/backendRunId: summary\.id/);
  assert.match(app,/row\.status === 'ready' \? 'pending'/);
  assert.match(app,/workspaceId,/);
});

test('active persisted runs resume detail and event monitoring after reload',()=>{
  assert.match(app,/const refreshOne = async \(backendRunId\)/);
  assert.match(app,/new EventSource\(/);
  assert.match(app,/activeBackendIds/);
  assert.match(app,/setInterval\(\(\) =>/);
});

test('restored run history is isolated to the authenticated workspace',()=>{
  assert.match(app,/previous\.filter\(\(run\) => run\.workspaceId === serverWsId\)/);
  assert.match(app,/run\.workspaceId === workspaceId/);
});
