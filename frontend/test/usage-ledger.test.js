import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildUsageLedgerRows, usageRowsToCsv } from '../src/lib/usage-ledger.js';

test('flattens task telemetry without task output content', () => {
  const [row] = buildUsageLedgerRows([{ objective: 'Build UI', status: 'completed', tasks: [{
    title: 'Implement', status: 'completed', providerId: 'openai', modelId: 'model',
    inputTokens: 12, outputTokens: 8, usageReported: true, estimatedCost: 0.01,
    latencyMs: 120, fallbackUsed: true, output: 'private'
  }] }]);
  assert.equal(row.inputTokens, 12);
  assert.equal(row.outputTokens, 8);
  assert.equal(row.fallbackUsed, true);
  assert.equal(Object.hasOwn(row, 'output'), false);
});

test('keeps missing usage and pricing unavailable', () => {
  const [row] = buildUsageLedgerRows([{ tasks: [{ inputTokens: 0, outputTokens: 0, usageReported: false }] }]);
  assert.equal(row.inputTokens, null);
  assert.equal(row.outputTokens, null);
  assert.equal(row.estimatedCost, null);
});

test('escapes CSV and neutralizes spreadsheet formulas', () => {
  const csv = usageRowsToCsv([{ objective: '=1+1', taskTitle: 'Task, one' }]);
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /"Task, one"/);
});

test('usage views provide mobile ledgers without forcing wide-table scrolling', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /divide-y divide-slate-200 lg:hidden/);
  assert.match(app, /More call details/);
  assert.match(app, /hidden overflow-x-auto lg:block/);
  assert.match(app, /md:hidden[\s\S]*?filteredRows\.map\(\(row, index\) =>/);
  assert.match(app, /hidden overflow-x-auto md:block/);
  assert.match(app, /row\.inputTokens == null \|\| row\.outputTokens == null \? 'Not reported'/);
});
