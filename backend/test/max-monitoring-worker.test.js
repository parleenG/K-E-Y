import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaxMonitoringWorker, hashMonitoringReport } from '../src/workers/max-monitoring-worker.js';

test('MAX monitoring worker claims due jobs with a fenced lease and releases the database client', async () => {
  const jobId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const workspaceId = '33333333-3333-4333-8333-333333333333';
  const calls = [];
  let released = false;
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT id,user_id,workspace_id,interval_seconds')) {
        return { rowCount: 1, rows: [{ id: jobId, user_id: userId, workspace_id: workspaceId, interval_seconds: 21600 }] };
      }
      if (sql.includes('RETURNING id,user_id,workspace_id,interval_seconds,lease_token')) {
        return { rowCount: 1, rows: [{ id: jobId, user_id: userId, workspace_id: workspaceId, interval_seconds: 21600, lease_token: values[3] }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() { released = true; }
  };
  const worker = createMaxMonitoringWorker({
    workerPool: { async connect() { return client; } },
    databaseContext: { async withWorkspaceTransaction() {}, async withUserTransaction() {} }
  });
  const jobs = await worker.claimCandidates();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, jobId);
  assert.equal(jobs[0].user_id, userId);
  assert.equal(jobs[0].workspace_id, workspaceId);
  assert.ok(jobs[0].lease_token);
  assert.equal(calls.some((call) => call.sql.includes('FOR UPDATE SKIP LOCKED')), true);
  assert.deepEqual(calls.find((call) => call.sql.includes('FOR UPDATE SKIP LOCKED')).values, [1], 'worker claims one job at a time so later leases do not expire while waiting in a local batch');
  assert.equal(released, true);
});


test('MAX monitoring report acknowledgement hash is deterministic and changes with report content', () => {
  const report = { generatedAt: '2026-12-12T12:00:00.000Z', findings: [{ type: 'failed_workflows', count: 1 }] };
  const first = hashMonitoringReport(report);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(hashMonitoringReport(report), first);
  assert.notEqual(hashMonitoringReport({ ...report, generatedAt: '2026-12-12T18:00:00.000Z' }), first);
});
