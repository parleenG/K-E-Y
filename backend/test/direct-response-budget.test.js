import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const executor = await readFile(new URL('../src/workers/provider-task-executor.js', import.meta.url), 'utf8');

test('provider executor enforces a bounded per-task output token budget', () => {
  assert.match(executor, /const requestedOutputTokens=Number\(task\.input\?\.maxOutputTokens\)/);
  assert.match(executor, /Math\.max\(256,Math\.min\(4096,requestedOutputTokens\)\)/);
  assert.match(executor, /generationConfig:\{maxOutputTokens\}/);
  assert.match(executor, /max_tokens:maxOutputTokens/);
});
