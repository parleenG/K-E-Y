import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('run hydration preserves bounded shared-context telemetry from provider task results', () => {
  assert.match(app, /const context = result\.context && typeof result\.context === 'object'/);
  assert.match(app, /estimatedTokens: Number\.isFinite\(result\.context\.estimatedTokens\)/);
  assert.match(app, /budgetTokens: Number\.isFinite\(result\.context\.budgetTokens\)/);
  assert.match(app, /includedItems: Number\.isFinite\(result\.context\.includedItems\)/);
  assert.match(app, /omittedItems: Number\.isFinite\(result\.context\.omittedItems\)/);
  assert.match(app, /truncatedItems: Number\.isFinite\(result\.context\.truncatedItems\)/);
  assert.match(app, /\n        context,\n/);
});

test('task inspector distinguishes estimated shared-context size from provider-reported usage', () => {
  assert.match(app, /Shared context/);
  assert.match(app, /Estimated tokens/);
  assert.match(app, /Context budget/);
  assert.match(app, /Included sources/);
  assert.match(app, /Omitted sources/);
  assert.match(app, /Partial sources/);
  assert.match(app, /Context tokens are estimates for shared dependency and project-memory content only/);
  assert.match(app, /Provider-reported input tokens are the authoritative usage measure/);
});
