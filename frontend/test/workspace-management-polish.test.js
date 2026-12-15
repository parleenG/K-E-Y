import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/workspace-management-polish.css', import.meta.url), 'utf8');
const workspaceRoute = await readFile(new URL('../../backend/src/routes/workspace.js', import.meta.url), 'utf8');

test('specialist agents can edit their role, instructions, capabilities and runtime', () => {
  for (const fragment of [
    'Edit specialist configuration',
    'System instructions',
    'Capabilities (comma-separated)',
    'Runtime',
    'onAgentsChange(agents.map((agent) => agent.id === editingAgentId',
    '/api/v1/workspace/agents'
  ]) assert.ok(app.includes(fragment), 'missing agent editor behavior: ' + fragment);
});

test('creating an agent waits for persistence before clearing the draft or showing success', () => {
  assert.match(app, /const saved = await onAgentsChange\(\[\.\.\.agents,[\s\S]*?if \(saved === false\) return;[\s\S]*?showToast\('Added specialist agent to workforce\.', 'success'\)/);
});

test('project memory entries can be edited through the existing scoped API', () => {
  for (const fragment of [
    'Edit context entry',
    'onUpdateMemory={async (id, entry)',
    '/api/v1/workspace/memory/',
    'method: \'PATCH\'',
  ]) assert.ok(app.includes(fragment), 'missing memory edit behavior: ' + fragment);
  assert.match(workspaceRoute, /SECRET_LIKE_MEMORY/);
});

test('projects can be renamed and their scope updated through the existing API', () => {
  for (const fragment of [
    'Edit project details',
    'onUpdateProject={async (id, changes)',
    '/api/v1/workspace/projects/',
    'Project details updated.'
  ]) assert.ok(app.includes(fragment), 'missing project edit behavior: ' + fragment);
});

test('project creation retains its draft when the save flow fails', () => {
  assert.match(app, /const saved = await onCreateProject\([\s\S]*?if \(saved === false\) return;[\s\S]*?setName\(''\)/);
  assert.match(app, /showToast\(`Created project "\$\{savedProject\.name\}"\./);
  assert.match(app, /showToast\(error\.message \|\| 'Could not create project\.', 'error'\);[\s\S]{0,40}return false;/);
});

test('memory creation retains its draft until the scoped save completes', () => {
  assert.match(app, /const saved = await onAddMemory\([\s\S]*?if \(saved === false\) return;[\s\S]*?setTitle\(''\)/);
  assert.match(app, /showToast\('Saved context entry to project memory\.', 'success'\);[\s\S]{0,30}return true;/);
});

test('workspace editors retain drafts when saves fail and provide accessible labels', () => {
  for (const fragment of [
    'if (saved === false) return;',
    'aria-label={`Edit ${agent.name}`}',
    'aria-label={`Edit ${memory.title}`}',
    'aria-label={`Edit ${project.name}`}',
    'No specialist agents yet',
    'No stored project context yet'
  ]) assert.ok(app.includes(fragment), 'missing edit safety or empty state: ' + fragment);
});

test('workspace management styling includes focus, mobile and reduced-motion safeguards', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /max-width: 639px/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});

test('account data export and deletion controls stay disabled until server endpoints exist', () => {
  assert.match(app, /Personal data export and account deletion are not available on this server yet/);
  assert.match(app, /disabled[\s\S]*?onClick=\{handleExportPersonalData\}[\s\S]*?Export unavailable/);
  assert.match(app, /disabled[\s\S]*?onClick=\{handleDeleteAccount\}[\s\S]*?Deletion unavailable/);
});

test('workspace synchronization cancels stale requests before mutating active workspace state',()=>{
  assert.ok(app.includes('let cancelled = false;'));
  assert.ok(app.includes('const syncWorkspaceResources = async () => {'));
  assert.ok(app.includes('if (cancelled) return;'));
  assert.ok(app.includes('if (workspaceSyncRef.current === syncKey) workspaceSyncRef.current = null;'));
  assert.ok(app.includes('cancelled = true;'));
});

test('build hydration cannot overwrite state after a workspace switch',()=>{
  const start = app.indexOf('const loadBuilds = async () => {');
  const update = app.indexOf('setBuilds((previous) => [', start);
  assert.ok(start >= 0 && update > start);
  assert.ok(app.indexOf('if (cancelled) return;', start) < update);
  assert.ok(app.includes('return () => { cancelled = true; };'));
});

test('provider list effects ignore responses after their workspace or modal is no longer active',()=>{
  assert.ok((app.match(/if \(cancelled\) return;\s*setProviders\(\(previous\) => reconcileServerProviders/g)||[]).length >= 2);
});
