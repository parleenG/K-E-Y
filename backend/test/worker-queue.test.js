import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createDatabaseContext} from '../src/db/pool.js';
import {createTaskWorker} from '../src/workers/task-worker.js';

const {Pool}=pg;

test('worker role can lease a queue row once and access only the verified workspace transaction', {
  skip:!process.env.DATABASE_URL
},async()=>{
  const admin=new Pool({connectionString:process.env.DATABASE_URL});
  const userId=randomUUID(),otherUserId=randomUUID(),workspaceId=randomUUID(),otherWorkspaceId=randomUUID(),runId=randomUUID(),taskId=randomUUID(),fencedRunId=randomUUID(),heartbeatRunId=randomUUID(),expiredRunId=randomUUID(),verifiedRunId=randomUUID(),verifiedSynthesisTaskId=randomUUID(),verifiedTaskId=randomUUID(),unavailableRunId=randomUUID(),unavailableSynthesisTaskId=randomUUID(),unavailableTaskId=randomUUID(),expiredVerifierRunId=randomUUID(),expiredSynthesisTaskId=randomUUID(),expiredVerifierTaskId=randomUUID();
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
      leaseDurationMs:200,
      heartbeatIntervalMs:40,
      executeTask:async()=>{
        await new Promise(resolve=>setTimeout(resolve,250));
        const lease=await admin.query(
          "SELECT lease_until>now()+interval '100 milliseconds' AS renewed FROM run_tasks WHERE workspace_id=$1 AND id=$2",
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

    // A verifier on a different model can mark the completed synthesis as independently verified.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[verifiedRunId,workspaceId,userId,'Independent verification pass',{concurrency:1}]);
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,input) VALUES ($1,$2,$3,'final_synthesis','Final synthesis','ready',$4),($5,$2,$3,'final_verification','Independent verification','pending',$6)",
      [verifiedSynthesisTaskId,workspaceId,verifiedRunId,{modelId:'model-synthesis' },verifiedTaskId,{modelId:'model-review'}]
    );
    await admin.query('INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',[workspaceId,verifiedRunId,verifiedTaskId,verifiedSynthesisTaskId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,verifiedRunId,userId]);
    const verificationWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async({task})=>task.key==='final_synthesis'
        ?{text:'Completed deliverable.'}
        :{text:JSON.stringify({
          verdict:'pass',
          summary:'The deliverable meets the objective.',
          checks:[{criterion:'The requested behavior is present.',status:'pass',evidence:'The synthesis contains the requested behavior.'}]
        })}
    });
    assert.equal(await verificationWorker.processCandidate({userId,workspaceId,runId:verifiedRunId}),true);
    assert.equal(await verificationWorker.processCandidate({userId,workspaceId,runId:verifiedRunId}),true);
    const verifiedState=await admin.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,verifiedRunId]);
    assert.equal(verifiedState.rows[0].status,'completed');
    assert.equal(verifiedState.rows[0].result.verified,true);
    assert.equal(verifiedState.rows[0].result.verificationStatus,'passed');

    // A provider failure in the verifier must not discard an otherwise completed deliverable.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'queued',$5)",[unavailableRunId,workspaceId,userId,'Verification unavailable',{concurrency:1}]);
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,input,result) VALUES ($1,$2,$3,'final_synthesis','Final synthesis','completed',$4,$5),($6,$2,$3,'final_verification','Independent verification','ready',$7,NULL)",
      [unavailableSynthesisTaskId,workspaceId,unavailableRunId,{modelId:'model-synthesis'},{text:'Completed deliverable.'},unavailableTaskId,{modelId:'model-review'}]
    );
    await admin.query('INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',[workspaceId,unavailableRunId,unavailableTaskId,unavailableSynthesisTaskId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,unavailableRunId,userId]);
    const unavailableWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{const error=new Error('Verifier provider unavailable');error.code='PROVIDER_CONFIGURATION_ERROR';throw error;}
    });
    assert.equal(await unavailableWorker.processCandidate({userId,workspaceId,runId:unavailableRunId}),true);
    const unavailableState=await admin.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,unavailableRunId]);
    assert.equal(unavailableState.rows[0].status,'completed');
    assert.equal(unavailableState.rows[0].result.verified,false);
    assert.equal(unavailableState.rows[0].result.verificationStatus,'unavailable');

    // An exhausted verifier lease also completes the deliverable without falsely verifying it.
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status,input) VALUES ($1,$2,$3,$4,'running',$5)",[expiredVerifierRunId,workspaceId,userId,'Verifier lease expired',{concurrency:1}]);
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,input,result) VALUES ($1,$2,$3,'final_synthesis','Final synthesis','completed',$4,$5),($6,$2,$3,'final_verification','Independent verification','running',$7,NULL)",
      [expiredSynthesisTaskId,workspaceId,expiredVerifierRunId,{modelId:'model-synthesis'},{text:'Completed deliverable.'},expiredVerifierTaskId,{modelId:'model-review'}]
    );
    await admin.query("UPDATE run_tasks SET attempt_count=2,max_attempts=2,lease_until=now()-interval '1 second',lease_token=$3 WHERE workspace_id=$1 AND id=$2",[workspaceId,expiredVerifierTaskId,randomUUID()]);
    await admin.query('INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',[workspaceId,expiredVerifierRunId,expiredVerifierTaskId,expiredSynthesisTaskId]);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,expiredVerifierRunId,userId]);
    const expiredVerifierWorker=createTaskWorker({
      databaseContext:database,
      findCandidates:async()=>[],
      releaseCandidate:async()=>{},
      executeTask:async()=>{throw new Error('Expired verifier must not execute again.');}
    });
    assert.equal(await expiredVerifierWorker.processCandidate({userId,workspaceId,runId:expiredVerifierRunId}),false);
    const expiredVerifierState=await admin.query('SELECT status,result FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,expiredVerifierRunId]);
    assert.equal(expiredVerifierState.rows[0].status,'completed');
    assert.equal(expiredVerifierState.rows[0].result.verified,false);
    assert.equal(expiredVerifierState.rows[0].result.verificationStatus,'unavailable');

    await assert.rejects(
      database.withWorkspaceTransaction(userId,otherWorkspaceId,async()=> 'cross-tenant access must fail'),
      {code:'WORKSPACE_ACCESS_DENIED'}
    );
  } finally {
    if(workerPool) await workerPool.end();
    await admin.query('DELETE FROM runs WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[workspaceId,[runId,fencedRunId,heartbeatRunId,expiredRunId,verifiedRunId,unavailableRunId,expiredVerifierRunId]]);
    await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
    await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);
    await admin.end();
  }
});
