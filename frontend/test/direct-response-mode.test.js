import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('simple conversation has a deterministic direct-response classifier', () => {
  assert.match(app, /function isDirectResponseIntent/);
  assert.match(app, /if \(!value \|\| buildUpdate \|\| isBuildIntentObjective\(value\)\) return false/);
  assert.match(app, /if \(complexIntent\.test\(value\)\) return false/);
});

test('direct responses skip planner and synthesis model calls', () => {
  assert.match(app, /const directResponse = isDirectResponseIntent/);
  assert.match(app, /directResponse \? null : selectProviderRoute/);
  assert.match(app, /let plannedTasks = directResponse \? \[\{/);\n  assert.match(app, /title: 'Direct response'/);
  assert.match(app, /if \(!directResponse\) backendTasks\.push\(/);
  assert.match(app, /directResponse \? directRoute : selectProviderRoute/);
});

test('direct response uses one low-complexity fast-cost route and bounded output', () => {
  assert.match(app, /requiredCapabilities: \['reasoning'\], complexity: 'low'/);
  assert.match(app, /model\.tier === 'fast'/);
  assert.match(app, /routingStrategy: 'cost'/);
  assert.match(app, /maxOutputTokens: 1024/);
  assert.match(app, /mappedTasks\.find\(\(task\) => task\.id !== 'final_synthesis'\)\?\.output/);
  assert.match(app, /tasks\.find\(\(task\) => task\.id !== 'final_synthesis'\)\?\.output/);
});

test('complex research and build requests retain multi-agent orchestration', () => {
  assert.match(app, /complexIntent = \/\\b\([^\n]*research/);
  assert.match(app, /buildUpdate: Boolean\(targetBuild\)/);
  assert.match(app, /const buildRequested = isBuildIntentObjective\(objective\) \|\| Boolean\(targetBuild\)/);
  assert.match(app, /Backend-owned objective planning/);\n  assert.match(app, /fetch\(directResponse \? '\/api\/v1\/runs' : '\/api\/v1\/runs\/auto'/);
});
