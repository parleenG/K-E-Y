import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('usage workspace compares whole-run input and output tokens from server aggregates', () => {
  assert.match(app, /runSummaries: payload\.runSummaries \|\| \[\]/);
  assert.match(app, /Whole-run token comparison/);
  assert.match(app, /baselineRun\.inputTokens \+ baselineRun\.outputTokens/);
  assert.match(app, /candidateRun\.inputTokens \+ candidateRun\.outputTokens/);
  assert.match(app, /baselineRun\.providerTaskCount === candidateRun\.providerTaskCount && routeSetsMatch/);
  assert.match(app, /Comparison withheld: task counts or provider\/model route sets differ/);
  assert.match(app, /handoff-generation output/);
});

test('token comparison refuses incomplete telemetry and warns that output quality must be matched', () => {
  assert.match(app, /run\.reportedEvents === run\.providerCalls/);
  assert.match(app, /run\.partialEvents === 0 && run\.missingEvents === 0 && run\.unresolvedEvents === 0/);
  assert.match(app, /Comparison unavailable: at least one run has missing, partial, or unresolved provider usage/);
  assert.match(app, /Compare equivalent objectives, task graphs, provider\/model routes and deliverable quality/);
  assert.match(app, /This view does not certify output equivalence/);
});
