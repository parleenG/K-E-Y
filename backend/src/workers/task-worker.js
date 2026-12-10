import { randomUUID } from 'node:crypto';
import { withWorkspaceTransaction } from '../db/pool.js';
import { verifyExecutionIntegrity } from './verification.js';

const RETRYABLE = new Set(['PROVIDER_UPSTREAM_ERROR','PROVIDER_TIMEOUT','PROVIDER_RATE_LIMITED','ETIMEDOUT','ECONNRESET']);
export function retryDelayMs(attempt) { return Math.min(30000,500*(2**(Math.max(1,Math.min(Number(attempt)||1,8))-1))); }
function failure(error) {
  const code=typeof error?.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(error.code)?error.code:'TASK_EXECUTION_FAILED';
  return {code,message:'Task execution failed. Check provider availability and task input.'};
}
export function createTaskWorker({databaseContext={withWorkspaceTransaction},executeTask,findCandidates,releaseCandidate=async()=>{},workerId=randomUUID(),pollIntervalMs=1000,concurrency=2,logger={error(){}}}={}) {
  if(typeof executeTask!=='function') throw new TypeError('executeTask adapter is required.');
  if(typeof findCandidates!=='function') throw new TypeError('findCandidates service query is required.');
  let stopped=false;
  async function claim(candidate) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status,input FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return null;
      const runConcurrency=Math.max(1,Math.min(8,Number(run.rows[0].input?.concurrency)||2));
      const active=await db.query("SELECT COUNT(*)::int AS count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until>now()",[candidate.workspaceId,candidate.runId]);
      if(active.rows[0].count>=runConcurrency) return null;
      const expired=await db.query("UPDATE run_tasks SET status='ready',lease_until=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until<now() RETURNING id,task_key",[candidate.workspaceId,candidate.runId]);
      for(const recovered of expired.rows) await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,recovered.id,'task.recovered','An expired worker lease was recovered.',{taskKey:recovered.task_key}]);
      const selected=await db.query(`SELECT t.* FROM run_tasks t WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='ready' AND (t.next_attempt_at IS NULL OR t.next_attempt_at<=now())
        AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
        WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')
        ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`,[candidate.workspaceId,candidate.runId]);
      if(!selected.rowCount) return null;
      const task=selected.rows[0];
      const dependencies=await db.query(
        `SELECT p.task_key,p.title,COALESCE(p.result->>'text',p.result->>'output') AS output
         FROM run_task_dependencies d
         JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
         WHERE d.workspace_id=$1 AND d.run_id=$2 AND d.task_id=$3
         ORDER BY p.created_at,p.id`,
        [candidate.workspaceId,candidate.runId,task.id]
      );
      const updated=await db.query("UPDATE run_tasks SET status='running',attempt_count=attempt_count+1,lease_until=now()+interval '90 seconds',updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status='ready' RETURNING attempt_count,max_attempts",[candidate.workspaceId,task.id]);
      if(!updated.rowCount) return null;
      await db.query("UPDATE runs SET status='running',started_at=COALESCE(started_at,now()),updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status IN ('queued','planning','running')",[candidate.workspaceId,candidate.runId]);
      await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.started','Task started: '+task.title,{workerId,attempt:updated.rows[0].attempt_count}]);
      return {...task,dependencyResults:dependencies.rows,attempt_count:updated.rows[0].attempt_count,max_attempts:updated.rows[0].max_attempts};
    });
  }
  async function settle(candidate,task,outcome) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return;
      const locked=await db.query('SELECT status,attempt_count,max_attempts FROM run_tasks WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,task.id]);
      if(!locked.rowCount||locked.rows[0].status!=='running') return;
      if(outcome.ok) {
        const result=outcome.result&&typeof outcome.result==='object'?outcome.result:{output:String(outcome.result??'')};
        if(JSON.stringify(result).length>200000) throw new Error('Task result exceeds storage limit.');
        await db.query("UPDATE run_tasks SET status='completed',result=$3,next_attempt_at=NULL,lease_until=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,result]);
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.completed','Task completed: '+task.title,{attempt:locked.rows[0].attempt_count}]);
        await db.query(`UPDATE run_tasks t SET status='ready',updated_at=now() WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='pending'
          AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
          WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')`,[candidate.workspaceId,candidate.runId]);
      } else {
        const err=failure(outcome.error),retry=RETRYABLE.has(outcome.error?.code)&&locked.rows[0].attempt_count<locked.rows[0].max_attempts;
        await db.query(`UPDATE run_tasks SET status=$3,result=$4,lease_until=NULL,next_attempt_at=CASE WHEN $5::boolean THEN now()+($6::int * interval '1 millisecond') ELSE NULL END,updated_at=now() WHERE workspace_id=$1 AND id=$2`,[candidate.workspaceId,task.id,retry?'ready':'failed',{error:err,retryable:retry,retryDelayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null},retry,retry?retryDelayMs(locked.rows[0].attempt_count):0]);
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,retry?'task.retry_scheduled':'task.failed',retry?'Temporary failure; task will be retried.':'Task failed: '+task.title,{error:err,retryable:retry,delayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null}]);
        if(!retry) {
          await db.query("UPDATE run_tasks SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status IN ('pending','ready')",[candidate.workspaceId,candidate.runId]);
          await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{error:err,failedTask:task.task_key}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.failed',$3,$4)",[candidate.workspaceId,candidate.runId,'Run failed after a task exhausted retries.',{failedTask:task.task_key,error:err}]);
          await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
          return;
        }
      }
      const counts=await db.query("SELECT COUNT(*) FILTER (WHERE status IN ('pending','ready','running','waiting_approval','verifying'))::int AS open,COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM run_tasks WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
      if(counts.rows[0].open===0&&counts.rows[0].failed===0) {
        await db.query("UPDATE runs SET status='verifying',updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId]);
        await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.verification_started',$3,$4)",[candidate.workspaceId,candidate.runId,'Deterministic execution integrity checks started.',{}]);
        const tasks=await db.query('SELECT id,task_key,title,status,attempt_count,result FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,id',[candidate.workspaceId,candidate.runId]);
        const dependencies=await db.query(
          `SELECT d.task_id,p.status AS parent_status
           FROM run_task_dependencies d
           JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
           WHERE d.workspace_id=$1 AND d.run_id=$2`,
          [candidate.workspaceId,candidate.runId]
        );
        const verification=verifyExecutionIntegrity({tasks:tasks.rows,dependencies:dependencies.rows});
        const result={
          tasks:tasks.rows.map(({id,status,...task})=>task),
          ...verification,
          error:verification.passed?null:{code:'EXECUTION_VERIFICATION_FAILED',message:'Execution integrity checks failed. Review task evidence before using this result.'}
        };
        if(verification.passed) {
          await db.query("UPDATE runs SET status='completed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,result]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.verification_completed',$3,$4)",[candidate.workspaceId,candidate.runId,'Execution integrity checks passed; content accuracy remains unverified.',{checks:verification.checks,evidence:verification.evidence}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.completed',$3,$4)",[candidate.workspaceId,candidate.runId,'Run completed. Execution checks passed; content accuracy is not verified.',{taskCount:tasks.rowCount,verified:false,verificationStatus:verification.verificationStatus}]);
        } else {
          await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,result]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.verification_failed',$3,$4)",[candidate.workspaceId,candidate.runId,'Execution integrity checks failed.',{checks:verification.checks,evidence:verification.evidence}]);
        }
        await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
        return;
      }
      await db.query(
        `UPDATE run_queue q SET available_at=CASE
          WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND (t.next_attempt_at IS NULL OR t.next_attempt_at<=now())) THEN now()
          WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND t.next_attempt_at>now()) THEN (
            SELECT min(t.next_attempt_at) FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='ready' AND t.next_attempt_at>now()
          )
          WHEN EXISTS (SELECT 1 FROM run_tasks t WHERE t.workspace_id=q.workspace_id AND t.run_id=q.run_id AND t.status='running') THEN now()+interval '5 seconds'
          ELSE now()+interval '30 seconds' END,
          lease_until=NULL,leased_by=NULL
         WHERE q.workspace_id=$1 AND q.run_id=$2`,
        [candidate.workspaceId,candidate.runId]
      );
    });
  }
  async function processCandidate(candidate) {
    const task=await claim(candidate);
    await releaseCandidate(candidate);
    if(!task) return false;
    let outcome;
    try {
      const result=await executeTask({userId:candidate.userId,workspaceId:candidate.workspaceId,runId:candidate.runId,task:{id:task.id,key:task.task_key,title:task.title,instructions:task.instructions,input:task.input,dependencyResults:task.dependencyResults,agentId:task.assigned_agent_id,providerConnectionId:task.assigned_provider_connection_id,attempt:task.attempt_count,maxAttempts:task.max_attempts}});
      outcome={ok:true,result};
    } catch(error) {
      logger.error('KEY worker task failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
      outcome={ok:false,error};
    }
    await settle(candidate,task,outcome);
    return true;
  }
  async function runOnce() {
    let count=0;
    for(const candidate of await findCandidates({limit:1,workerId})) {
      if(stopped) break;
      if(await processCandidate(candidate)) count++;
    }
    return count;
  }
  async function workerLoop() {
    while(!stopped) {
      try {
        if(await runOnce()===0) await new Promise(resolve=>setTimeout(resolve,pollIntervalMs));
      } catch(error) {
        logger.error('KEY worker loop error',{code:failure(error).code});
        await new Promise(resolve=>setTimeout(resolve,pollIntervalMs));
      }
    }
  }
  async function start() {
    stopped=false;
    const count=Math.max(1,Math.min(8,Number(concurrency)||2));
    await Promise.all(Array.from({length:count},()=>workerLoop()));
  }
  return {runOnce,start,stop(){stopped=true;},processCandidate};
}
