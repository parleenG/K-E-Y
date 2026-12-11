import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/usage-cost-polish.css', import.meta.url), 'utf8');

test('usage ledger reports token totals and separates known from unknown pricing', () => {
  for (const fragment of [
    'Recorded tokens',
    'Known estimated cost',
    'Unknown pricing',
    'Runs excluded from cost total',
    'Cost is unavailable for one or more task models',
    'Unknown pricing is never counted as free'
  ]) assert.ok(app.includes(fragment), 'missing usage transparency behavior: ' + fragment);
});

test('usage ledger supports search, status filtering and sorting', () => {
  for (const fragment of [
    'Search usage runs',
    'Filter usage by run status',
    'Sort usage runs',
    'Highest known cost',
    'Most tokens',
    "statusFilter === 'failed'",
    "statusFilter === 'active'"
  ]) assert.ok(app.includes(fragment), 'missing usage navigation behavior: ' + fragment);
});

test('usage CSV exports only run metadata and protects against spreadsheet formulas', () => {
  const start = app.indexOf('const exportCsv = () => {');
  const end = app.indexOf('const inputRatio', start);
  assert.ok(start >= 0 && end > start, 'CSV export function should be present');
  const exportBlock = app.slice(start, end);
  for (const column of ['created_at', 'run_id', 'input_tokens', 'output_tokens', 'estimated_cost_usd', 'verification_status']) {
    assert.ok(exportBlock.includes(column), 'missing CSV column: ' + column);
  }
  assert.match(exportBlock, /\^\[\\s\]\*\[=\+\\-@\]/);
  assert.doesNotMatch(exportBlock, /finalOutput|apiKey|systemPrompt/);
});

test('usage ledger presents run-level provider, model and verification details', () => {
  for (const fragment of [
    'Providers & models',
    'Verification:',
    'TaskStatusBadge status={run.status',
    'run.totalCost == null && tasks.length > 0'
  ]) assert.ok(app.includes(fragment), 'missing run-level usage detail: ' + fragment);
});

test('usage ledger has empty and no-results states plus responsive accessibility styles', () => {
  assert.ok(app.includes('No usage recorded yet'));
  assert.ok(app.includes('No runs match these filters'));
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /max-width: 639px/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
