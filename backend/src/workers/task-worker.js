import { randomUUID } from 'node:crypto';
import { withWorkspaceTransaction } from '../db/pool.js';
import { deriveRunVerification } from './verification.js';

const RETRYABLE = new Set(['PROVIDER_UPSTREAM_ERROR','PROVIDER_TIMEOUT','PROVIDER_RATE_LIMITED','ETIMEDOUT','ECONNRESET']);
export function retryDelayMs(attempt) { return Math.min(30000,500*(2**(Math.max(1,Math.min(Number(attempt)||1,8))-1))); }
function failure(error) {
  const code=typeof error?.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(error.code)?error.code:'TASK_EXECUTION_FAILED';
  return {code,message:'Task execution failed. Check provider availability and task input.'};
}
export function createTaskWorker({
  databaseContext={withWorkspaceTransaction},
  executeTask,
  findCandidates,
  releaseCandidate=async()=>{},
  workerId=randomUUID(),
  pollIntervalMs=1000,
  concurrency=2,
  leaseDurationMs=90000,
  heartbeatIntervalMs=30000,
  logger={error(){}}
}={}) {
  if(typeof executeTask!=='function') throw new TypeError('executeTask adapter is required.');
  if(typeof findCandidates!=='function') throw new TypeError('findCandidates service query is required.');
  const leaseMs=Math.max(10,Math.min(900000,Number(leaseDurationMs)||90000));
  const heartbeatMs=Math.max(5,Math.min(leaseMs-1,Number(heartbeatIntervalMs)||30000));
  let stopped=false;

  async function finalizeRunIfSettled(db,candidate) {
    const counts=await db.query("SELECT COUNT(*) FILTER (WHERE status IN ('pending','ready','running','waiting_approval','verifying'))::int AS open,COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM run_tasks WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
    if(counts.rows[0].open!==0||counts.rows[0].failed!==0) return false;
    const tasks=await db.query('SELECT task_key,title,attempt_count,result,assigned_provider_connection_id,input,status FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',[candidate.workspaceId,candidate.runId]);
    const verification=deriveRunVerification(tasks.rows);
    const taskSummaries=tasks.rows.map(({task_key,title,attempt_count,result})=>({task_key,title,attempt_count,result}));
    const runResult={tasks:taskSummaries,verified:verification.verified,verificationStatus:verification.status,verification:verification.details};
    await db.query("UPDATE runs SET status='completed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,runResult]);
    const completionMessage=verification.verified?'All tasks completed and independent model review passed.':'All tasks completed; verification status: '+verification.status+'.';
    await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.completed',$3,$4)",[candidate.workspaceId,candidate.runId,completionMessage,{taskCount:tasks.rowCount,verified:verification.verified,verificationStatus:verification.status}]);
    await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
    return true;
  }

  async function claim(candidate) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status,input FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return null;
      const runConcurrency=Math.max(1,Math.min(8,Number(run.rows[0].input?.concurrency)||2));
      const active=await db.query("SELECT COUNT(*)::int AS count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until>now()",[candidate.workspaceId,candidate.runId]);
      if(active.rows[0].count>=runConcurrency) return null;
      const expired=await db.query("UPDATE run_tasks SET status=CASE WHEN attempt_count>=max_attempts THEN 'failed' ELSE 'ready' END,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until<now() RETURNING id,task_key,status,attempt_count,max_attempts",[candidate.workspaceId,candidate.runId]);
      for(const recovered of expired.rows) {
        if(recovered.status==='failed'&&recovered.task_key==='final_verification') {
          const err={code:'VERIFICATION_LEASE_EXPIRED',message:'Independent verification exhausted its worker lease attempts.'};
          await db.query("UPDATE run_tasks SET status='completed',result=$3,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,recovered.id,{verificationError:err,retryable:false}]);
          await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,recovered.id,'verification.unavailable','Independent verification was unavailable after its worker lease attempts.',{taskKey:recovered.task_key,error:err}]);
          continue;
        }
        if(recovered.status==='failed') {
          const err={code:'TASK_LEASE_EXPIRED',message:'Task worker lease expired after the maximum number of attempts.'};
          await db.query('UPDATE run_tasks SET result=$3 WHERE workspace_id=$1 AND id=$2',[candidate.workspaceId,recovered.id,{error:err,retryable:false}]);
          await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,recovered.id,'task.failed','Task exhausted its attempts after worker lease expiry.',{taskKey:recovered.task_key,attempt:recovered.attempt_count,maxAttempts:recovered.max_attempts,error:err}]);
          await db.query("UPDATE run_tasks SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status IN ('pending','ready','running','waiting_approval','verifying')",[candidate.workspaceId,candidate.runId]);
          await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{error:err,failedTask:recovered.task_key}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.failed',$3,$4)",[candidate.workspaceId,candidate.runId,'Run failed after a task exhausted its worker attempts.',{failedTask:recovered.task_key,error:err}]);
          await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
          return null;
        }
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,recovered.id,'task.recovered','An expired worker lease was recovered.',{taskKey:recovered.task_key,attempt:recovered.attempt_count,maxAttempts:recovered.max_attempts}]);
      }
      if(await finalizeRunIfSettled(db,candidate)) return null;
      const selected=await db.query(`SELECT t.* FROM run_tasks t WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='ready' AND (t.next_attempt_at IS NULL OR t.next_attempt_at<=now())
        AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
        WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')
        ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`,[candidate.workspaceId,candidate.runId]);
      if(!selected.rowCount) return null;
      const task=selected.rows[0];
      const dependencyLimit=task.task_key==='final_verification'?5000:20000;
      const dependencies=await db.query(
        `SELECT p.task_key,p.title,
           LEFT(COALESCE(p.result->>'text',p.result->>'output',''),$4::int) AS output,
           LENGTH(COALESCE(p.result->>'text',p.result->>'output',''))>$4::int AS truncated
         FROM run_task_dependencies d
         JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
         WHERE d.workspace_id=$1 AND d.run_id=$2 AND d.task_id=$3
         ORDER BY p.created_at,p.id`,
        [candidate.workspaceId,candidate.runId,task.id,dependencyLimit]
      );
      const leaseToken=randomUUID();
      const updated=await db.query("UPDATE run_tasks SET status='running',attempt_count=attempt_count+1,lease_until=now()+($3::int * interval '1 millisecond'),lease_token=$4,updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status='ready' RETURNING attempt_count,max_attempts,lease_token",[candidate.workspaceId,task.id,leaseMs,leaseToken]);
      if(!updated.rowCount) return null;
      await db.query("UPDATE runs SET status='running',started_at=COALESCE(started_at,now()),updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status IN ('queued','planning','running')",[candidate.workspaceId,candidate.runId]);
      await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.started','Task started: '+task.title,{workerId,attempt:updated.rows[0].attempt_count}]);
      return {...task,dependencyResults:dependencies.rows,attempt_count:updated.rows[0].attempt_count,max_attempts:updated.rows[0].max_attempts,leaseToken:updated.rows[0].lease_token};
    });
  }

  async function renewLease(candidate,task) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const result=await db.query(
        "UPDATE run_tasks SET lease_until=now()+($4::int * interval '1 millisecond'),updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status='running' AND lease_token=$3 RETURNING id",
        [candidate.workspaceId,task.id,task.leaseToken,leaseMs]
      );
      return result.rowCount===1;
    });
  }

  async function settle(candidate,task,outcome) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return false;
      const locked=await db.query('SELECT status,attempt_count,max_attempts,lease_token FROM run_tasks WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,task.id]);
      if(!locked.rowCount||locked.rows[0].status!=='running'||locked.rows[0].lease_token!==task.leaseToken) return false;
      if(outcome.ok) {
        const result=outcome.result&&typeof outcome.result==='object'?outcome.result:{output:String(outcome.result??'')};
        if(JSON.stringify(result).length>200000) throw new Error('Task result exceeds storage limit.');
        await db.query("UPDATE run_tasks SET status='completed',result=$3,next_attempt_at=NULL,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,result]);
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.completed','Task completed: '+task.title,{attempt:locked.rows[0].attempt_count}]);
        await db.query(`UPDATE run_tasks t SET status='ready',updated_at=now() WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='pending'
          AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
          WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')`,[candidate.workspaceId,candidate.runId]);
      } else {
        const err=failure(outcome.error),retry=RETRYABLE.has(outcome.error?.code)&&locked.rows[0].attempt_count<locked.rows[0].max_attempts;
        const verificationUnavailable=task.task_key==='final_verification'&&!retry;
        const nextTaskStatus=retry?'ready':verificationUnavailable?'completed':'failed';
        const taskResult=verificationUnavailable
          ?{verificationError:err,retryable:false}
          :{error:err,retryable:retry,retryDelayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null};
        await db.query(`UPDATE run_tasks SET status=$3,result=$4,lease_until=NULL,lease_token=NULL,next_attempt_at=CASE WHEN $5::boolean THEN now()+($6::int * interval '1 millisecond') ELSE NULL END,updated_at=now() WHERE workspace_id=$1 AND id=$2`,[candidate.workspaceId,task.id,nextTaskStatus,taskResult,retry,retry?retryDelayMs(locked.rows[0].attempt_count):0]);
        const eventType=retry?'task.retry_scheduled':verificationUnavailable?'verification.unavailable':'task.failed';
        const eventMessage=retry?'Temporary failure; task will be retried.':verificationUnavailable?'Independent verification was unavailable after its allowed attempts.':'Task failed: '+task.title;
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,eventType,eventMessage,{error:err,retryable:retry,delayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null}]);
        if(!retry&&!verificationUnavailable) {
          await db.query("UPDATE run_tasks SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status IN ('pending','ready','running','waiting_approval','verifying')",[candidate.workspaceId,candidate.runId]);
          await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{error:err,failedTask:task.task_key}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.failed',$3,$4)",[candidate.workspaceId,candidate.runId,'Run failed after a task exhausted retries.',{failedTask:task.task_key,error:err}]);
          await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
          return true;
        }
      }
      if(await finalizeRunIfSettled(db,candidate)) return true;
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
      return true;
    });
  }

  async function processCandidate(candidate) {
    const task=await claim(candidate);
    await releaseCandidate(candidate);
    if(!task) return false;
    let outcome;
    let heartbeatInFlight=null;
    const heartbeat=async()=>{
      if(heartbeatInFlight) return heartbeatInFlight;
      heartbeatInFlight=(async()=>{
        try {
          const owned=await renewLease(candidate,task);
          if(!owned) logger.error('KEY worker task lease lost',{runId:candidate.runId,taskId:task.id});
        } catch(error) {
          logger.error('KEY worker lease renewal failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
        }
      })().finally(()=>{heartbeatInFlight=null;});
      return heartbeatInFlight;
    };
    const timer=setInterval(()=>{void heartbeat();},heartbeatMs);
    timer.unref?.();
    try {
      const result=await executeTask({userId:candidate.userId,workspaceId:candidate.workspaceId,runId:candidate.runId,task:{id:task.id,key:task.task_key,title:task.title,instructions:task.instructions,input:task.input,dependencyResults:task.dependencyResults,agentId:task.assigned_agent_id,providerConnectionId:task.assigned_provider_connection_id,attempt:task.attempt_count,maxAttempts:task.max_attempts,leaseToken:task.leaseToken}});
      outcome={ok:true,result};
    } catch(error) {
      logger.error('KEY worker task failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
      outcome={ok:false,error};
    } finally {
      clearInterval(timer);
      if(heartbeatInFlight) await heartbeatInFlight;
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
