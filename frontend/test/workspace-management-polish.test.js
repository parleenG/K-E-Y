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

test('project memory entries can be edited through the existing scoped API', () => {
  for (const fragment of [
    'Edit context entry',
    'onUpdateMemory={async (id, entry)',
    '/api/v1/workspace/memory/',
    'method: \'PATCH\'',
    'SECRET_LIKE_MEMORY'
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
