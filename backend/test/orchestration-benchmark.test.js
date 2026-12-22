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

test('live K.E.Y adapter builds scoped and broadcast DAGs and attributes fallback usage', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = [
    'KEY_BENCHMARK_API_URL',
    'KEY_BENCHMARK_BEARER_TOKEN',
    'KEY_BENCHMARK_WORKSPACE_ID',
    'KEY_BENCHMARK_TARGETS_JSON'
  ];
  const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const submitted = [];
  process.env.KEY_BENCHMARK_API_URL = 'https://key.example.invalid';
  process.env.KEY_BENCHMARK_BEARER_TOKEN = 'test-only-token';
  process.env.KEY_BENCHMARK_WORKSPACE_ID = '00000000-0000-4000-8000-000000000001';
  process.env.KEY_BENCHMARK_TARGETS_JSON = JSON.stringify({
    gemini: { providerConnectionId: '00000000-0000-4000-8000-000000000011', modelId: 'gemini-test' },
    openai: { providerConnectionId: '00000000-0000-4000-8000-000000000012', modelId: 'gpt-test' },
    openrouter: { providerConnectionId: '00000000-0000-4000-8000-000000000013', modelId: 'router-test' },
    groq: { providerConnectionId: '00000000-0000-4000-8000-000000000014', modelId: 'groq-test' }
  });
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/api/v1/runs')) {
      submitted.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ run: { id: 'benchmark-run-' + submitted.length } }), {
        status: 201, headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response(JSON.stringify({
      run: { status: 'completed' },
      tasks: ['analyze', 'design', 'verify'].map((key, index) => ({
        task_key: 'bench_' + key,
        status: 'completed',
        result: {
          provider: index === 1 ? 'openai' : 'gemini',
          fallbackUsed: index === 1,
          text: 'completed ' + key,
          inputTokens: 100 + index,
          outputTokens: 20 + index
        }
      }))
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const { runTask: runLiveTask } = await import('../../benchmarks/adapters/key-runs.mjs?adapter-contract-test');
    const task = catalog.tasks.find((entry) => entry.id === 'context-scope');
    const scoped = await runLiveTask({ task, provider: 'gemini', contextMode: 'scoped' });
    const broadcast = await runLiveTask({ task, provider: 'gemini', contextMode: 'broadcast' });

    assert.deepEqual(submitted[0].tasks[0].dependsOn, []);
    assert.deepEqual(submitted[0].tasks[1].dependsOn, ['bench_analyze']);
    assert.deepEqual(submitted[0].tasks[2].dependsOn, ['bench_design']);
    assert.deepEqual(submitted[1].tasks[2].dependsOn, ['bench_analyze', 'bench_design']);
    assert.equal(submitted[0].tasks[0].input.fallbackRoutes.length, 3);
    assert.equal(scoped.status, 'completed');
    assert.equal(scoped.fallbackSteps, 1);
    assert.deepEqual(scoped.providersUsed.sort(), ['gemini', 'openai']);
    assert.equal(scoped.inputTokens, 303);
    assert.equal(scoped.outputTokens, 63);
    assert.equal(scoped.usageBasis, 'provider-reported');
    assert.equal(broadcast.status, 'completed');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});
