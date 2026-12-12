import '../config/env.js';
import pg from 'pg';
import { createDatabaseContext } from '../db/pool.js';
import { getDatabaseSslOptions } from '../db/connection-options.js';
import { createTaskWorker } from './task-worker.js';
import { createProviderTaskExecutor } from './provider-task-executor.js';
import { createProviderUsageLedger } from './provider-usage-ledger.js';
import { getEnvironmentCredentialBroker, closeEnvironmentCredentialBroker } from '../security/credential-broker.js';
import { createRunVerifier } from './verification.js';
import { createMaxMonitoringWorker } from './max-monitoring-worker.js';

const {Pool}=pg;
const connectionString=process.env.KEY_WORKER_DATABASE_URL;
if(!connectionString) throw new Error('KEY_WORKER_DATABASE_URL is required for the isolated worker database role.');
const rawPool=new Pool({
  connectionString,
  ssl:getDatabaseSslOptions(),
  max:Number(process.env.KEY_WORKER_POOL_MAX||5),
  connectionTimeoutMillis:5000,
  idleTimeoutMillis:30000,
  application_name:'key-worker'
});
const workerPool={
  async connect() {
    const client=await rawPool.connect();
    try { await client.query('SET ROLE key_worker'); return client; }
    catch(error) { client.release(); throw error; }
  }
};
const databaseContext=createDatabaseContext(workerPool);
const credentialBroker=getEnvironmentCredentialBroker();
const usageLedger=createProviderUsageLedger({databaseContext});
const maxMonitoringWorker=createMaxMonitoringWorker({
  workerPool,databaseContext,
  pollIntervalMs:Number(process.env.KEY_MAX_MONITOR_POLL_MS||30000),
  logger:{error(message,details){process.stderr.write(JSON.stringify({level:'error',message,...details})+'\n');}}
});

async function findCandidates({limit=10,workerId}) {
  const client=await workerPool.connect();
  try {
    await client.query('BEGIN');
    const selected=await client.query(
      `SELECT workspace_id,run_id,user_id FROM run_queue
       WHERE available_at<=now() AND (lease_until IS NULL OR lease_until<=now())
       ORDER BY available_at,created_at
       LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [Math.max(1,Math.min(Number(limit)||10,25))]
    );
    for(const row of selected.rows) {
      await client.query(
        "UPDATE run_queue SET leased_by=$3,lease_until=now()+interval '2 minutes',attempts=attempts+1 WHERE workspace_id=$1 AND run_id=$2",
        [row.workspace_id,row.run_id,workerId]
      );
    }
    await client.query('COMMIT');
    return selected.rows.map(row=>({workspaceId:row.workspace_id,runId:row.run_id,userId:row.user_id}));
  } catch(error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally { client.release(); }
}

async function releaseCandidate(candidate,workerId) {
  try {
    await databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||['completed','failed','cancelled'].includes(run.rows[0].status)) {
        await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2 AND leased_by=$3',[candidate.workspaceId,candidate.runId,workerId]);
        return;
      }
      await db.query(
        `UPDATE run_queue q SET
           available_at=CASE
             WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND (t.next_attempt_at IS NULL OR t.next_attempt_at<=now())) THEN now()
             WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND t.next_attempt_at>now()) THEN (
               SELECT min(t.next_attempt_at) FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND t.next_attempt_at>now()
             )
             WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='running') THEN now()+interval '5 seconds'
             ELSE now() END,
           lease_until=NULL,leased_by=NULL
         WHERE q.workspace_id=$1 AND q.run_id=$2 AND q.leased_by=$3`,
        [candidate.workspaceId,candidate.runId,workerId]
      );
    });
  } catch(error) {
    if(error.code!=='WORKSPACE_ACCESS_DENIED') throw error;
    const client=await workerPool.connect();
    try {
      await client.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2 AND leased_by=$3',[candidate.workspaceId,candidate.runId,workerId]);
    } finally { client.release(); }
  }
}

const worker=createTaskWorker({
  databaseContext,
  executeTask:createProviderTaskExecutor({databaseContext,credentialBroker,usageLedger}),
  verifyRun:createRunVerifier({databaseContext}),
  findCandidates,
  releaseCandidate,
  pollIntervalMs:Number(process.env.KEY_WORKER_POLL_MS||1000),
  concurrency:Number(process.env.KEY_WORKER_CONCURRENCY||2),
  logger:{error(message,details){process.stderr.write(JSON.stringify({level:'error',message,...details})+'\n');}}
});
let stopping=false;
async function shutdown(signal) {
  if(stopping) return;
  stopping=true;
  process.stdout.write('KEY worker stopping after current task ('+signal+').\n');
  maxMonitoringWorker.stop();
  worker.stop();
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
try {
  await credentialBroker.health();
  process.stdout.write('KEY task worker and MAX monitoring worker started.\n');
  void maxMonitoringWorker.start();
  await worker.start();
} finally {
  await maxMonitoringWorker.stop().catch(()=>{});
  await closeEnvironmentCredentialBroker().catch(()=>{});
  await rawPool.end();
  process.stdout.write('KEY task worker stopped.\n');
}
