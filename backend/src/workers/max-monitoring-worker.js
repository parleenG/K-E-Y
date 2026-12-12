import { createHash, randomUUID } from 'node:crypto';
import { hasMaxProAccess, readMaxSubscription } from '../max/subscription.js';
import { indexWorkspaceMetadata } from '../max/indexer.js';
import { buildMaxMonitoringFindings } from '../max/monitoring.js';

export function hashMonitoringReport(report) {
  return createHash('sha256').update(JSON.stringify(report)).digest('hex');
}

function safeCode(error) {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code) ? error.code : 'MAX_MONITORING_FAILED';
  return code;
}

export function createMaxMonitoringWorker({
  workerPool,
  databaseContext,
  workerId = randomUUID(),
  pollIntervalMs = 30000,
  indexWorkspace = indexWorkspaceMetadata,
  buildFindings = buildMaxMonitoringFindings,
  leaseSeconds = 1800,
  logger = { error() {} },
  now = () => new Date()
} = {}) {
  if (!workerPool || typeof workerPool.connect !== 'function') throw new TypeError('workerPool.connect is required.');
  if (!databaseContext?.withWorkspaceTransaction || !databaseContext?.withUserTransaction) throw new TypeError('A scoped database context is required.');
  let stopped = false;
  let loopPromise = null;
  let timer = null;
  let wake = null;

  async function claimCandidates(limit = 1) {
    const client = await workerPool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query(
        `SELECT id,user_id,workspace_id,interval_seconds
         FROM public.max_monitoring_jobs
         WHERE enabled=true AND next_run_at<=now()
           AND (lease_until IS NULL OR lease_until<=now())
         ORDER BY next_run_at,created_at
         LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [Math.max(1, Math.min(Number(limit) || 1, 10))]
      );
      const jobs = [];
      for (const row of selected.rows) {
        const leaseToken = randomUUID();
        const updated = await client.query(
          `UPDATE public.max_monitoring_jobs
           SET leased_by=$2,lease_until=now()+($3::int * interval '1 second'),
               lease_token=$4,attempt_count=attempt_count+1,updated_at=now()
           WHERE id=$1 AND enabled=true
           RETURNING id,user_id,workspace_id,interval_seconds,lease_token`,
          [row.id, workerId, Math.max(60, Math.min(Number(leaseSeconds) || 600, 1800)), leaseToken]
        );
        if (updated.rowCount) jobs.push(updated.rows[0]);
      }
      await client.query('COMMIT');
      return jobs;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function updateJob(job, sql, values) {
    const client = await workerPool.connect();
    try {
      await client.query(sql, values);
    } finally {
      client.release();
    }
  }

  async function processCandidate(job) {
    const subscription = await readMaxSubscription(databaseContext, job.user_id);
    if (!hasMaxProAccess(subscription, now())) {
      await updateJob(job,
        `UPDATE public.max_monitoring_jobs
         SET enabled=false,lease_until=NULL,leased_by=NULL,lease_token=NULL,
             last_error_code='MAX_PRO_INACTIVE',updated_at=now()
         WHERE id=$1 AND lease_token=$2`,
        [job.id, job.lease_token]);
      return;
    }

    const result = await databaseContext.withWorkspaceTransaction(job.user_id, job.workspace_id, async (db) => {
      const index = await indexWorkspace(db, { workspaceId: job.workspace_id, userId: job.user_id });
      const usage = await db.query(
        `SELECT id,provider,model_id,outcome,http_status,error_code,started_at
         FROM public.provider_usage_events
         WHERE workspace_id=$1 AND started_at>=now()-interval '7 days'
         ORDER BY started_at DESC,id DESC LIMIT 500`,
        [job.workspace_id]
      );
      return { index, usage: usage.rows };
    });
    const report = buildFindings({
      snapshot: { ...result.index.snapshot, indexedItems: result.index.indexedItems },
      providerUsage: result.usage,
      indexMetadata: {
        lastIndexedAt: result.index.lastIndexedAt,
        sourceWatermarks: result.index.sourceWatermarks,
        counts: result.index.counts,
        completeWithinWindow: result.index.completeWithinWindow
      },
      now: now()
    });
    const reportHash = hashMonitoringReport(report);
    await updateJob(job,
      `UPDATE public.max_monitoring_jobs
       SET last_scanned_at=now(),
           next_run_at=now() + (interval_seconds * interval '1 second'),
           last_findings=$3::jsonb,last_findings_hash=$4,last_error_code=NULL,attempt_count=0,
           lease_until=NULL,leased_by=NULL,lease_token=NULL,updated_at=now()
       WHERE id=$1 AND lease_token=$2 AND enabled=true`,
      [job.id, job.lease_token, JSON.stringify(report), reportHash]);
  }

  async function failCandidate(job, error) {
    const code = safeCode(error);
    await updateJob(job,
      `UPDATE public.max_monitoring_jobs
       SET last_error_code=$3,next_run_at=now()+interval '15 minutes',
           lease_until=NULL,leased_by=NULL,lease_token=NULL,updated_at=now()
       WHERE id=$1 AND lease_token=$2 AND enabled=true`,
      [job.id, job.lease_token, code]);
    logger.error('MAX background monitoring scan failed', { jobId: job.id, code });
  }

  function sleep() {
    return new Promise((resolve) => {
      wake = resolve;
      timer = setTimeout(() => {
        timer = null;
        wake = null;
        resolve();
      }, Math.max(1000, Math.min(Number(pollIntervalMs) || 30000, 300000)));
    });
  }

  async function run() {
    while (!stopped) {
      try {
        const jobs = await claimCandidates();
        for (const job of jobs) {
          if (stopped) break;
          try { await processCandidate(job); }
          catch (error) {
            try { await failCandidate(job, error); }
            catch (updateError) { logger.error('MAX monitoring lease recovery failed', { jobId: job.id, code: safeCode(updateError) }); }
          }
        }
      } catch (error) {
        logger.error('MAX monitoring queue poll failed', { code: safeCode(error) });
      }
      if (!stopped) await sleep();
    }
  }

  return {
    start() {
      if (loopPromise) return loopPromise;
      stopped = false;
      loopPromise = run().finally(() => { loopPromise = null; });
      return loopPromise;
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (wake) wake();
      wake = null;
      return loopPromise || Promise.resolve();
    },
    claimCandidates,
    processCandidate
  };
}
