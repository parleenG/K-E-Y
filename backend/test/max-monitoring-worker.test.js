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

test('MAX monitoring worker stores the exact report and its hash in one fenced update', async () => {
  const userId = '22222222-2222-4222-8222-222222222222';
  const workspaceId = '33333333-3333-4333-8333-333333333333';
  const job = { id: '11111111-1111-4111-8111-111111111111', user_id: userId, workspace_id: workspaceId, lease_token: 'lease-token' };
  const now = new Date('2026-12-12T12:00:00.000Z');
  const report = { generatedAt: now.toISOString(), findings: [{ id: 'failed-build', severity: 'warning' }] };
  const calls = [];
  let workspaceScope = null;
  let indexScope = null;
  const worker = createMaxMonitoringWorker({
    workerPool: {
      async connect() {
        return {
          async query(sql, values = []) { calls.push({ sql, values }); return { rowCount: 1, rows: [] }; },
          release() {}
        };
      }
    },
    databaseContext: {
      async withUserTransaction(id, operation) {
        assert.equal(id, userId);
        return operation({ async query() { return { rows: [{ plan_code: 'pro', subscription_status: 'active', current_period_end: '2026-12-13T00:00:00.000Z' }] }; } });
      },
      async withWorkspaceTransaction(id, wid, operation) {
        workspaceScope = [id, wid];
        return operation({ async query() { return { rows: [] }; } });
      }
    },
    indexWorkspace: async (_db, scope) => {
      indexScope = scope;
      return { snapshot: { projects: [], agents: [], runs: [], tasks: [], builds: [], providers: [], chatSessions: [], events: [] }, indexedItems: 0, lastIndexedAt: now.toISOString(), sourceWatermarks: {}, counts: {}, completeWithinWindow: true };
    },
    buildFindings: () => report,
    now: () => now
  });
  await worker.processCandidate(job);
  const update = calls.find((call) => call.sql.includes('last_findings_hash=$4'));
  assert.ok(update, 'worker must persist report and fingerprint');
  assert.equal(update.values[2], JSON.stringify(report));
  assert.equal(update.values[3], hashMonitoringReport(report));
  assert.ok(update.sql.includes('last_findings=$3::jsonb,last_findings_hash=$4'), 'report and hash must commit atomically');
  assert.deepEqual(workspaceScope, [userId, workspaceId]);
  assert.deepEqual(indexScope, { workspaceId, userId });
});

test('MAX monitoring worker disables a scheduled job when MAX Pro access has expired', async () => {
  const job = { id: '11111111-1111-4111-8111-111111111111', user_id: '22222222-2222-4222-8222-222222222222', workspace_id: '33333333-3333-4333-8333-333333333333', lease_token: 'lease-token' };
  let workspaceScanCalled = false;
  const calls = [];
  const worker = createMaxMonitoringWorker({
    workerPool: {
      async connect() {
        return {
          async query(sql, values = []) { calls.push({ sql, values }); return { rowCount: 1, rows: [] }; },
          release() {}
        };
      }
    },
    databaseContext: {
      async withUserTransaction(_id, operation) { return operation({ async query() { return { rows: [] }; } }); },
      async withWorkspaceTransaction() { workspaceScanCalled = true; throw new Error('Expired MAX Pro must not scan a workspace'); }
    }
  });
  await worker.processCandidate(job);
  assert.equal(workspaceScanCalled, false);
  const update = calls.find((call) => call.sql.includes("last_error_code='MAX_PRO_INACTIVE'"));
  assert.ok(update, 'expired subscription disables scheduled monitoring');
  assert.equal(update.values[0], job.id);
  assert.equal(update.values[1], job.lease_token);
});
