import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUsageLedgerRows, usageRowsToCsv } from '../src/lib/usage-ledger.js';

test('usage ledger flattens persisted task telemetry without task content', () => {
  const rows = buildUsageLedgerRows([{
    createdAt: '2026-12-11T10:00:00.000Z',
    objective: 'Build a landing page',
    status: 'completed',
    tasks: [{
      id: 'coding',
      title: 'Implement UI',
      status: 'completed',
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      inputTokens: 120,
      outputTokens: 80,
      usageReported: true,
      estimatedCost: 0.0002,
      latencyMs: 950,
      fallbackUsed: true,
      output: 'PRIVATE GENERATED CONTENT'
    }]
  }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].inputTokens, 120);
  assert.equal(rows[0].estimatedCost, 0.0002);
  assert.equal(rows[0].fallbackUsed, true);
  assert.equal(Object.hasOwn(rows[0], 'output'), false);
});

test('unreported provider usage remains unavailable rather than becoming zero', () => {
  const [row] = buildUsageLedgerRows([{
    tasks: [{ title: 'Task', inputTokens: 0, outputTokens: 0, usageReported: false, estimatedCost: null }]
  }]);
  assert.equal(row.inputTokens, null);
  assert.equal(row.outputTokens, null);
  assert.equal(row.estimatedCost, null);
});

test('CSV export escapes values and neutralizes spreadsheet formulas', () => {
  const csv = usageRowsToCsv([{
    objective: '=HYPERLINK("https://example.com","click")',
    taskTitle: 'Task, one',
    provider: 'provider',
    model: 'model',
    runStatus: 'completed',
    taskStatus: 'completed',
    createdAt: '2026-12-11',
    inputTokens: 10,
    outputTokens: 20,
    estimatedCost: 0.01,
    latencyMs: 100,
    fallbackUsed: false
  }]);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /"Task, one"/);
  assert.match(csv, /10,20,0.01,100,No/);
});
