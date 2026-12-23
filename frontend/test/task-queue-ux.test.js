import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const appUrl = new URL('../src/App.jsx', import.meta.url);

test('task navigation shows real execution queue instead of decorative topology', async () => {
  const app = await readFile(appUrl, 'utf8');
  assert.match(app, /label: 'Task Queue'/);
  assert.match(app, /function TaskQueueWorkspace/);
  assert.match(app, /Run progress/);
  assert.match(app, /Execution queue/);
  assert.doesNotMatch(app, /Topology Graph|Supervisor Core & Context Router|TasksAndTopologyWorkspace/);
});
