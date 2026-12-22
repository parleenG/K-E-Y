import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTask } from '../../benchmarks/adapters/fixture.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const catalog = JSON.parse(await readFile(resolve(root, 'benchmarks/tasks.json'), 'utf8'));

test('golden benchmark contains 25 to 40 unique multi-step tasks', () => {
  assert.ok(catalog.tasks.length >= 25 && catalog.tasks.length <= 40);
  assert.equal(new Set(catalog.tasks.map((task) => task.id)).size, catalog.tasks.length);
  for (const task of catalog.tasks) {
    assert.ok(task.objective.length > 30, task.id);
    assert.ok(task.requiredSignals.length >= 2, task.id);
    assert.ok(task.steps.length >= 3, task.id);
  }
});

test('benchmark task dependencies exist and are acyclic', () => {
  for (const task of catalog.tasks) {
    const keys = new Set(task.steps.map((step) => step.key));
    for (const step of task.steps) {
      for (const dependency of step.dependsOn) assert.ok(keys.has(dependency), `${task.id}: ${dependency}`);
      assert.ok(!step.dependsOn.includes(step.key), task.id);
    }
    const visited = new Set();
    const visit = (key, stack = new Set()) => {
      assert.ok(!stack.has(key), `${task.id} contains a dependency cycle`);
      if (visited.has(key)) return;
      stack.add(key);
      const step = task.steps.find((entry) => entry.key === key);
      for (const dependency of step.dependsOn) visit(dependency, stack);
      stack.delete(key);
      visited.add(key);
    };
    for (const step of task.steps) visit(step.key);
  }
});

test('fixture adapter emits every required evaluation signal without external calls', async () => {
  const task = catalog.tasks[0];
  const result = await runTask({ task, provider: 'gemini', contextMode: 'scoped', index: 0 });
  assert.equal(result.status, 'completed');
  assert.equal(result.simulated, true);
  for (const signal of task.requiredSignals) assert.ok(result.output.toLowerCase().includes(signal.toLowerCase()));
});
