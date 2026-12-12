import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createDatabaseContext} from '../src/db/pool.js';
import {createTaskWorker} from '../src/workers/task-worker.js';
import {createRunVerifier} from '../src/workers/verification.js';

const {Pool}=pg;

test('worker role can lease a queue row once and access only the verified workspace transaction', {
  skip:!process.env.DATABASE_URL
},async()=>{
  const admin=new Pool({connectionString:process.env.DATABASE_URL});
  const userId=randomUUID(),otherUserId=randomUUID(),workspaceId=randomUUID(),otherWorkspaceId=randomUUID(),runId=randomUUID(),taskId=randomUUID(),fencedRunId=randomUUID(),heartbeatRunId=randomUUID(),expiredRunId=randomUUID(),verificationRunId=randomUUID(),verificationTaskId=randomUUID(),reviewUnavailableRunId=randomUUID(),reviewSynthesisId=randomUUID(),reviewTaskId=randomUUID(),expiredFenceRunId=randomUUID(),verificationHeartbeatRunId=randomUUID(),verificationFencedRunId=randomUUID(),cancelledRunId=randomUUID(),cancelledTaskId=randomUUID(),projectId=randomUUID(),memoryRunId=randomUUID(),memoryTaskId=randomUUID(),manualMemoryId=randomUUID();
  const email=userId+'@worker-ci.invalid',otherEmail=otherUserId+'@worker-ci.invalid';
  let workerPool;
  try {
    try {
      await admin.query("CREATE ROLE key_worker_login LOGIN PASSWORD 'ci-only-worker-password' NOSUPERUSER NOBYPASSRLS");
    } catch(error) {
      if(error.code!=='42710') throw error;
      await admin.query("ALTER ROLE key_worker_login WITH LOGIN PASSWORD 'ci-only-worker-password' NOSUPERUSER NOBYPASSRLS");
    }
    const databaseName=new URL(process.env.DATABASE_URL).pathname.slice(1);
    await admin.query('GRANT CONNECT ON DATABASE "'+databaseName.replaceAll('"','""')+'" TO key_worker_login');
    await admin.query('GRANT USAGE ON SCHEMA public TO key_worker_login');
    await admin.query('GRANT key_worker TO key_worker_login');
    await admin.query('INSERT INTO users (id,email,display_name) VALUES ($1,$2,$3),($4,$5,$6)',[userId,email,'Worker test',otherUserId,otherEmail,'Other user']);
    await admin.query('INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',[workspaceId,'Worker workspace','worker-'+userId.slice(0,8),userId,otherWorkspaceId,'Other workspace','other-'+otherUserId.slice(0,8),otherUserId]);
    await admin.query('INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,$3),($4,$5,$6)',[workspaceId,userId,'owner',otherWorkspaceId,otherUserId,'owner']);
    await admin.query('INSERT INTO projects (id,workspace_id,created_by,name,description) VALUES ($1,$2,$3,$4,$5)',[projectId,workspaceId,userId,'Shared context project','Worker project memory test']);
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[runId,workspaceId,userId,'Worker queue test',{concurrency:2}]);
    const secondTaskId=randomUUID();
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,$4,$5,'ready'),($6,$2,$3,$7,$8,'ready')",[taskId,workspaceId,runId,'first','First task',secondTaskId,'second','Second task']);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,runId,userId]);

    const workerUrl=new URL(process.env.DATABASE_URL);
    workerUrl.username='key_worker_login';
    workerUrl.password='ci-only-worker-password';
    workerPool=new Pool({connectionString:workerUrl.toString(),max:2});
    const rolePool={async connect(){const client=await workerPool.connect();try{await client.query('SET ROLE key_worker');return client;}catch(error){client.release();throw error;}}};
    const first=await rolePool.connect(),second=await rolePool.connect();
    try {
      await first.query('BEGIN');
      await second.query('BEGIN');
      const query="SELECT run_id FROM run_queue WHERE workspace_id=$1 AND run_id=$2 AND available_at<=now() AND (lease_until IS NULL OR lease_until<=now()) ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED";
      const a=await first.query(query,[workspaceId,runId]);
      const b=await second.query(query,[workspaceId,runId]);
      assert.equal(a.rowCount,1);
      assert.equal(b.rowCount,0);
      await first.query("UPDATE run_queue SET lease_until=now()+interval '2 minutes',leased_by='ci-worker' WHERE workspace_id=$1 AND run_id=$2",[workspaceId,runId]);
      await first.query('COMMIT');
      await second.query('COMMIT');
    } finally {
      try{await first.query('ROLLBACK');}catch{}
      try{await second.query('ROLLBACK');}catch{}
      first.release();second.release();
    }
    const database=createDatabaseContext(rolePool);
    const visible=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const result=await db.query('SELECT id FROM run_tasks WHERE workspace_id=$1 AND run_id=$2',[workspaceId,runId]);
      return result.rowCount;
    });
    assert.equal(visible,2);

    let activeTasks=0,maxActiveTasks=0,startedTasks=0,releaseTasks;
    const bothStarted=new Promise(resolve=>{releaseTasks=resolve;});
    const taskWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async({task})=>{
        activeTasks++;
        maxActiveTasks=Math.max(maxActiveTasks,activeTasks);
        startedTasks++;
        if(startedTasks===2) releaseTasks();
        await bothStarted;
        activeTasks--;
        return {text:'Completed '+task.key};
      }
    });
    const candidate={userId,workspaceId,runId};
    const processed=await Promise.all([
      taskWorker.processCandidate(candidate),
      taskWorker.processCandidate(candidate)
    ]);
    assert.deepEqual(processed,[true,true]);
    assert.equal(maxActiveTasks,2);
    const completed=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const run=await db.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,runId]);
      const tasks=await db.query('SELECT status,lease_token FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY task_key',[workspaceId,runId]);
      return {run:run.rows[0],tasks:tasks.rows};
    });
    assert.equal(completed.run.status,'completed');
    assert.equal(completed.run.result.verified,false);
    assert.deepEqual(completed.run.result.tasks.map(row=>row.title),['First task','Second task']);
    assert.deepEqual(completed.tasks.map(row=>row.status),['completed','completed']);
    assert.deepEqual(completed.tasks.map(row=>row.lease_token),[null,null]);

    // Completed execution now enters a distinct verification stage before the run is finalized.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[verificationRunId,workspaceId,userId,'Verify execution evidence',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,'final_synthesis','Final synthesis','ready')",[verificationTaskId,workspaceId,verificationRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,verificationRunId,userId]);
    const verifyingWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>({text:'The completed task produced a substantive output.'}),
      verifyRun:createRunVerifier({databaseContext:database})
    });
    const verificationCandidate={userId,workspaceId,runId:verificationRunId};
    assert.equal(await verifyingWorker.processCandidate(verificationCandidate),true);
    const awaitingVerification=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const result=await db.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,verificationRunId]);
      return result.rows[0];
    });
    assert.equal(awaitingVerification.status,'verifying');
    assert.equal(awaitingVerification.result.verificationStatus,'pending');
    assert.equal(await verifyingWorker.processCandidate(verificationCandidate),true);
    const verifiedStage=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const result=await db.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,verificationRunId]);
      return result.rows[0];
    });
    assert.equal(verifiedStage.status,'completed');
    assert.equal(verifiedStage.result.verified,false);
    assert.equal(verifiedStage.result.verificationStatus,'structural_checks_passed');
    assert.equal(verifiedStage.result.verification.semanticVerification,'not_performed');
    assert.equal(verifiedStage.result.verification.checks.every(check=>check.passed),true);

    // An unavailable independent reviewer must not turn a completed deliverable into a failed run.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[reviewUnavailableRunId,workspaceId,userId,'Preserve the deliverable when review is unavailable',{concurrency:1}]);
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,result,input,max_attempts) VALUES ($1,$2,$3,'final_synthesis','Final synthesis','completed',$4,$5,2),($6,$2,$3,'final_verification','Independent model review','ready',NULL,$7,2)",
      [reviewSynthesisId,workspaceId,reviewUnavailableRunId,{text:'The requested deliverable is complete.'},{modelId:'model-a',providerType:'openai'},reviewTaskId,{modelId:'model-b',providerType:'gemini'}]
    );
    await admin.query('INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',[workspaceId,reviewUnavailableRunId,reviewTaskId,reviewSynthesisId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,reviewUnavailableRunId,userId]);
    const reviewFailureWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{
        const error=new Error('Temporary reviewer provider outage.');
        error.code='PROVIDER_UPSTREAM_ERROR';
        throw error;
      },
      verifyRun:createRunVerifier({databaseContext:database})
    });
    const reviewCandidate={userId,workspaceId,runId:reviewUnavailableRunId};
    assert.equal(await reviewFailureWorker.processCandidate(reviewCandidate),true);
    const firstReviewAttempt=await admin.query('SELECT status,attempt_count FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,reviewTaskId]);
    assert.equal(firstReviewAttempt.rows[0].status,'ready');
    assert.equal(firstReviewAttempt.rows[0].attempt_count,1);
    await admin.query("UPDATE run_tasks SET next_attempt_at=now()-interval '1 second' WHERE workspace_id=$1 AND id=$2",[workspaceId,reviewTaskId]);
    assert.equal(await reviewFailureWorker.processCandidate(reviewCandidate),true);
    const unavailableReview=await admin.query('SELECT status,result FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,reviewTaskId]);
    assert.equal(unavailableReview.rows[0].status,'completed');
    assert.equal(unavailableReview.rows[0].result.verificationError.code,'PROVIDER_UPSTREAM_ERROR');
    const preservedRun=await admin.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,reviewUnavailableRunId]);
    assert.equal(preservedRun.rows[0].status,'verifying');
    assert.equal(await reviewFailureWorker.processCandidate(reviewCandidate),true);
    const finalizedReview=await admin.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,reviewUnavailableRunId]);
    assert.equal(finalizedReview.rows[0].status,'completed');
    assert.equal(finalizedReview.rows[0].result.verified,false);
    assert.equal(finalizedReview.rows[0].result.verificationStatus,'model_review_unavailable');
    const preservedSynthesis=await admin.query('SELECT result FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,reviewSynthesisId]);
    assert.equal(preservedSynthesis.rows[0].result.text,'The requested deliverable is complete.');

    // A worker that loses the queue lease must not finalize or release the replacement worker's lease.
    const staleVerificationWorkerId='stale-verification-worker';
    const replacementVerificationWorkerId='replacement-verification-worker';
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'verifying',$5)",[verificationFencedRunId,workspaceId,userId,'Verification ownership fencing',{concurrency:1}]);
    await admin.query("INSERT INTO run_queue (workspace_id,run_id,user_id,leased_by,lease_until) VALUES ($1,$2,$3,$4,now()+interval '2 minutes')",[workspaceId,verificationFencedRunId,userId,replacementVerificationWorkerId]);
    const staleVerificationWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      workerId:staleVerificationWorkerId,
      executeTask:async()=>({text:'unused'}),
      verifyRun:async()=>({verified:false,verificationStatus:'structural_checks_passed',checks:[],findings:[]})
    });
    assert.equal(await staleVerificationWorker.processCandidate({userId,workspaceId,runId:verificationFencedRunId}),false);
    const fencedVerification=await admin.query(
      'SELECT r.status,q.leased_by,q.lease_until>now() AS lease_active FROM runs r JOIN run_queue q ON q.workspace_id=r.workspace_id AND q.run_id=r.id WHERE r.workspace_id=$1 AND r.id=$2',
      [workspaceId,verificationFencedRunId]
    );
    assert.equal(fencedVerification.rows[0].status,'verifying');
    assert.equal(fencedVerification.rows[0].leased_by,replacementVerificationWorkerId);
    assert.equal(fencedVerification.rows[0].lease_active,true);

    // A long independent review must keep its run-queue lease alive.
    const verificationWorkerId='verification-heartbeat-worker';
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'verifying',$5)",[verificationHeartbeatRunId,workspaceId,userId,'Verification queue heartbeat',{concurrency:1}]);
    await admin.query("INSERT INTO run_queue (workspace_id,run_id,user_id,leased_by,lease_until) VALUES ($1,$2,$3,$4,now()+interval '1 second')",[workspaceId,verificationHeartbeatRunId,userId,verificationWorkerId]);
    const queueHeartbeatWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      workerId:verificationWorkerId,
      candidateLeaseDurationMs:2000,
      candidateHeartbeatIntervalMs:400,
      executeTask:async()=>({text:'unused'}),
      verifyRun:async()=>{
        await new Promise(resolve=>setTimeout(resolve,450));
        const lease=await admin.query("SELECT lease_until>now()+interval '1 second' AS renewed FROM run_queue WHERE workspace_id=$1 AND run_id=$2",[workspaceId,verificationHeartbeatRunId]);
        assert.equal(lease.rows[0].renewed,true);
        return {verified:false,verificationStatus:'structural_checks_passed',checks:[],findings:[]};
      }
    });
    assert.equal(await queueHeartbeatWorker.processCandidate({userId,workspaceId,runId:verificationHeartbeatRunId}),true);
    const finalizedHeartbeatRun=await admin.query("SELECT status FROM runs WHERE workspace_id=$1 AND id=$2",[workspaceId,verificationHeartbeatRunId]);
    assert.equal(finalizedHeartbeatRun.rows[0].status,'completed');

    // A stale attempt must not overwrite a result after another worker has taken ownership.
    const fencedTaskId=randomUUID(),replacementToken=randomUUID();
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[fencedRunId,workspaceId,userId,'Lease fencing test',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,'fenced','Fenced task','ready')",[fencedTaskId,workspaceId,fencedRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,fencedRunId,userId]);
    const fencedWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{
        await admin.query('UPDATE run_tasks SET lease_token=$2,lease_until=now()+interval \'2 minutes\' WHERE workspace_id=$1 AND id=$3',[workspaceId,replacementToken,fencedTaskId]);
        return {text:'Stale result must be discarded.'};
      }
    });
    assert.equal(await fencedWorker.processCandidate({userId,workspaceId,runId:fencedRunId}),true);
    const fenced=await admin.query('SELECT status,result,lease_token FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,fencedTaskId]);
    assert.equal(fenced.rows[0].status,'running');
    assert.equal(fenced.rows[0].result,null);
    assert.equal(fenced.rows[0].lease_token,replacementToken);

    // An expired worker cannot commit merely because its old token has not yet been replaced.
    const expiredFenceTaskId=randomUUID();
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[expiredFenceRunId,workspaceId,userId,'Expired lease fencing',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,'expired_fence','Expired fence task','ready')",[expiredFenceTaskId,workspaceId,expiredFenceRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,expiredFenceRunId,userId]);
    const expiredFenceWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{
        await admin.query("UPDATE run_tasks SET lease_until=now()-interval '1 second' WHERE workspace_id=$1 AND id=$2",[workspaceId,expiredFenceTaskId]);
        return {text:'An expired lease must not commit this result.'};
      }
    });
    assert.equal(await expiredFenceWorker.processCandidate({userId,workspaceId,runId:expiredFenceRunId}),true);
    const expiredFenceState=await admin.query('SELECT status,result,lease_until FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,expiredFenceTaskId]);
    assert.equal(expiredFenceState.rows[0].status,'running');
    assert.equal(expiredFenceState.rows[0].result,null);
    assert.ok(expiredFenceState.rows[0].lease_until<new Date());

    const expiredTaskId=randomUUID();
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'running',$5)",[expiredRunId,workspaceId,userId,'Expired lease retry bound',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,attempt_count,max_attempts,lease_until,lease_token) VALUES ($1,$2,$3,'expired','Expired task','running',2,2,now()-interval '1 second',$4)",[expiredTaskId,workspaceId,expiredRunId,randomUUID()]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,expiredRunId,userId]);
    let expiredExecutionCalls=0;
    const expiryWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{expiredExecutionCalls++;return {text:'Must not run again.'};}
    });
    assert.equal(await expiryWorker.processCandidate({userId,workspaceId,runId:expiredRunId}),false);
    const expiredState=await admin.query(
      'SELECT r.status AS run_status,t.status AS task_status,t.result FROM runs r JOIN run_tasks t ON t.workspace_id=r.workspace_id AND t.run_id=r.id WHERE r.workspace_id=$1 AND r.id=$2',
      [workspaceId,expiredRunId]
    );
    assert.equal(expiredExecutionCalls,0);
    assert.equal(expiredState.rows[0].run_status,'failed');
    assert.equal(expiredState.rows[0].task_status,'failed');
    assert.equal(expiredState.rows[0].result.error.code,'TASK_LEASE_EXPIRED');

    // A live worker renews its lease while provider execution is still running.
    const heartbeatTaskId=randomUUID();
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[heartbeatRunId,workspaceId,userId,'Lease heartbeat test',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,'heartbeat','Heartbeat task','ready')",[heartbeatTaskId,workspaceId,heartbeatRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,heartbeatRunId,userId]);
    const heartbeatWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      leaseDurationMs:2000,
      heartbeatIntervalMs:400,
      executeTask:async()=>{
        await new Promise(resolve=>setTimeout(resolve,450));
        const lease=await admin.query(
          "SELECT lease_until>now()+interval '1 second' AS renewed FROM run_tasks WHERE workspace_id=$1 AND id=$2",
          [workspaceId,heartbeatTaskId]
        );
        assert.equal(lease.rows[0].renewed,true);
        return {text:'Lease remained active during long execution.'};
      }
    });
    assert.equal(await heartbeatWorker.processCandidate({userId,workspaceId,runId:heartbeatRunId}),true);
    const heartbeatResult=await admin.query('SELECT status,lease_token FROM run_tasks WHERE workspace_id=$1 AND id=$2',[workspaceId,heartbeatTaskId]);
    assert.equal(heartbeatResult.rows[0].status,'completed');
    assert.equal(heartbeatResult.rows[0].lease_token,null);

    // Cancelling a run must abort the active provider execution and discard its result.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[cancelledRunId,workspaceId,userId,'Cancel active execution',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,'cancel_active','Active task','ready')",[cancelledTaskId,workspaceId,cancelledRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,cancelledRunId,userId]);
    let cancellationObserved=false;
    const cancellationWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      cancellationPollIntervalMs:20,
      executeTask:async({signal})=>{
        await admin.query("UPDATE runs SET status='cancelled',completed_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,cancelledRunId]);
        await admin.query("UPDATE run_tasks SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,cancelledTaskId]);
        await new Promise((resolve,reject)=>{
          if(signal.aborted) { cancellationObserved=true; reject(Object.assign(new Error('Cancelled'),{name:'AbortError'})); return; }
          signal.addEventListener('abort',()=>{cancellationObserved=true;reject(Object.assign(new Error('Cancelled'),{name:'AbortError'}));},{once:true});
        });
        return {text:'This result must be discarded.'};
      }
    });
    assert.equal(await cancellationWorker.processCandidate({userId,workspaceId,runId:cancelledRunId}),true);
    assert.equal(cancellationObserved,true);
    const cancelledState=await admin.query(
      'SELECT r.status AS run_status,t.status AS task_status,t.result FROM runs r JOIN run_tasks t ON t.workspace_id=r.workspace_id AND t.run_id=r.id WHERE r.workspace_id=$1 AND r.id=$2',
      [workspaceId,cancelledRunId]
    );
    assert.equal(cancelledState.rows[0].run_status,'cancelled');
    assert.equal(cancelledState.rows[0].task_status,'cancelled');
    assert.equal(cancelledState.rows[0].result,null);

    // Project memory is retrieved for matching tasks and compact handoffs persist for later runs.
    await admin.query("INSERT INTO memory_items (id,workspace_id,project_id,owner_user_id,scope,source_type,content,metadata) VALUES ($1,$2,$3,$4,'project','manual_project_decision',$5,$6)",
      [manualMemoryId,workspaceId,projectId,userId,'Refresh token rotation is required for JWT authentication.',{title:'JWT authentication decision',category:'decision',source:'User decision'}]);
    await admin.query("INSERT INTO runs (id,workspace_id,project_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,$5,'queued',$6)",
      [memoryRunId,workspaceId,projectId,userId,'Use shared JWT project context',{concurrency:1}]);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,instructions,status) VALUES ($1,$2,$3,'memory_consumer','Review JWT refresh token rotation','Use the saved project decision when implementing the refresh-token flow.','ready')",
      [memoryTaskId,workspaceId,memoryRunId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,memoryRunId,userId]);
    let receivedProjectMemory=[];
    const memoryWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async({task})=>{
        receivedProjectMemory=task.projectMemoryResults;
        return {text:'Implemented the refresh-token flow.',handoff:'Rotate refresh tokens and preserve revocation checks across sessions.'};
      }
    });
    assert.equal(await memoryWorker.processCandidate({userId,workspaceId,runId:memoryRunId}),true);
    assert.equal(receivedProjectMemory.length,1);
    assert.equal(receivedProjectMemory[0].source_type,'manual_project_decision');
    assert.match(receivedProjectMemory[0].output,/Refresh token rotation/);
    const savedHandoffs=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const result=await db.query("SELECT content,metadata FROM memory_items WHERE workspace_id=$1 AND project_id=$2 AND source_type='agent_handoff' AND scope='project'",[workspaceId,projectId]);
      return result.rows;
    });
    assert.equal(savedHandoffs.length,1);
    assert.match(savedHandoffs[0].content,/revocation checks/);
    assert.equal(savedHandoffs[0].metadata.authority,'agent_generated');
    assert.equal(savedHandoffs[0].metadata.verificationStatus,'unverified');
    assert.equal(savedHandoffs[0].metadata.taskId,memoryTaskId);

    await assert.rejects(
      database.withWorkspaceTransaction(userId,otherWorkspaceId,async()=> 'cross-tenant access must fail'),
      {code:'WORKSPACE_ACCESS_DENIED'}
    );
  } finally {
    if(workerPool) await workerPool.end();
    await admin.query('DELETE FROM runs WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[workspaceId,[runId,fencedRunId,heartbeatRunId,expiredRunId,verificationRunId,reviewUnavailableRunId,expiredFenceRunId,verificationHeartbeatRunId,verificationFencedRunId,cancelledRunId,memoryRunId]]);
    await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
    await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);
    await admin.end();
  }
});
