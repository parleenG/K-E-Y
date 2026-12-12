import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMaxMonitoringFindings } from '../src/max/monitoring.js';

test('MAX monitoring reports only evidence-backed workflow, task and provider signals', () => {
  const now = new Date('2026-12-12T12:00:00.000Z');
  const report = buildMaxMonitoringFindings({
    now,
    snapshot: {
      indexedItems: 4,
      runs: [
        { id: 'run-failed', status: 'failed', updatedAt: '2026-12-10T12:00:00.000Z' },
        { id: 'run-old', status: 'failed', updatedAt: '2026-11-01T12:00:00.000Z' }
      ],
      tasks: [
        { id: 'task-stale', status: 'running', updatedAt: '2026-12-10T00:00:00.000Z' },
        { id: 'task-current', status: 'pending', updatedAt: '2026-12-12T11:00:00.000Z' }
      ],
      builds: [{ id: 'build-failed', status: 'failed' }]
    },
    indexMetadata: {
      lastIndexedAt: '2026-12-12T11:59:00.000Z',
      sourceWatermarks: { runs: '2026-12-10T12:00:00.000Z' },
      counts: { runs: 500, tasks: 4 },
      completeWithinWindow: false
    },
    providerUsage: [
      { id: 'usage-failed', outcome: 'failed', http_status: 500 },
      { id: 'usage-rate-limit', outcome: 'failed', http_status: 429, error_code: 'PROVIDER_RATE_LIMITED' },
      { id: 'usage-ok', outcome: 'succeeded', http_status: 200 }
    ]
  });
  assert.equal(report.index.lastIndexedAt, '2026-12-12T11:59:00.000Z');
  assert.deepEqual(report.index.atLimitSources, ['runs']);
  assert.equal(report.index.completeWithinWindow, false);
  assert.equal(report.summary.failedWorkflows, 1);
  assert.equal(report.summary.staleTasks, 1);
  assert.equal(report.summary.failedBuilds, 1);
  assert.equal(report.summary.failedProviderCalls, 2);
  assert.equal(report.summary.rateLimitedCalls, 1);
  assert.equal(report.findings.some((item) => item.evidenceIds.includes('run-old')), false);
  assert.equal(report.limitations.some((item) => item.includes('root-cause')), true);
});

test('MAX monitoring returns no synthetic findings when evidence is empty', () => {
  const report = buildMaxMonitoringFindings({ snapshot: {}, providerUsage: [], now: new Date('2026-12-12T12:00:00.000Z') });
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.summary, { failedWorkflows: 0, staleTasks: 0, failedBuilds: 0, failedProviderCalls: 0, rateLimitedCalls: 0 });
});
