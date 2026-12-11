import test from 'node:test';
import assert from 'node:assert/strict';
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
