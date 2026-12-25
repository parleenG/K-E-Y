import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import { createDatabaseContext } from '../src/db/pool.js';
import { createRunRouter } from '../src/routes/runs.js';

const {Pool}=pg;
test('run lifecycle enforces tenant scope, DAG validity, idempotency and persisted SSE events',{skip:!process.env.DATABASE_URL},async()=>{
 const admin=new Pool({connectionString:process.env.DATABASE_URL});
 const role='key_runs_ci_runtime',rolePassword='ci-runs-runtime-password';
 const userId=randomUUID(),workspaceId=randomUUID(),otherUserId=randomUUID(),otherWorkspaceId=randomUUID(),plannerConnectionId=randomUUID();
 const email='runs-'+userId+'@key-ci.invalid',otherEmail='other-runs-'+otherUserId+'@key-ci.invalid';
 const secret=randomBytes(32).toString('base64url');
 let runtime,server;
 try {
  await admin.query("DO $$ BEGIN CREATE ROLE key_runs_ci_runtime LOGIN PASSWORD 'ci-runs-runtime-password' NOSUPERUSER NOBYPASSRLS; EXCEPTION WHEN duplicate_object THEN ALTER ROLE key_runs_ci_runtime WITH LOGIN PASSWORD 'ci-runs-runtime-password' NOSUPERUSER NOBYPASSRLS; END $$");
  const dbName=new URL(process.env.DATABASE_URL).pathname.slice(1).replaceAll('"','""');
  await admin.query('GRANT CONNECT ON DATABASE "'+dbName+'" TO '+role);
  await admin.query('GRANT key_app_runtime TO '+role);
  await admin.query('GRANT USAGE ON SCHEMA public TO '+role);
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO '+role);
  await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO '+role);
  await admin.query(
   'INSERT INTO users (id,email,display_name,age_attested_at,age_policy_version) VALUES ($1,$2,$3,now(),$4),($5,$6,$7,now(),$4)',
   [userId,email,'Run Test','18-plus-v1',otherUserId,otherEmail,'Other User']
  );
  await admin.query(
   'INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',
   [workspaceId,'Run Workspace','runs-'+userId,userId,otherWorkspaceId,'Other Workspace','other-runs-'+otherUserId,otherUserId]
  );
  await admin.query(
   'INSERT INTO workspace_memberships (workspace_id,user_id,role,status) VALUES ($1,$2,$3,$4),($5,$6,$3,$4)',
   [workspaceId,userId,'owner','active',otherWorkspaceId,otherUserId]
  );
  await admin.query(
   "INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '1 hour')",
   [userId,createHash('sha256').update(secret).digest()]
  );
  await admin.query(
   "INSERT INTO provider_connections (id,workspace_id,owner_user_id,provider,display_name,secret_ciphertext,secret_nonce,wrapped_data_key,encryption_key_version,base_url,status) VALUES ($1,$2,$3,'openai','Planner',decode(repeat('00',32),'hex'),decode(repeat('00',12),'hex'),decode(repeat('00',32),'hex'),'ci-v1','https://api.openai.com/v1','connected')",
   [plannerConnectionId,workspaceId,userId]
  );
  const runtimeUrl=new URL(process.env.DATABASE_URL);runtimeUrl.username=role;runtimeUrl.password=rolePassword;
  runtime=new Pool({connectionString:runtimeUrl.toString(),max:3});
  const databaseContext=createDatabaseContext(runtime);
  const app=express();app.use(express.json());
  app.use('/api/v1/runs',createRunRouter({databaseContext}));
  app.use('/api/v1/run-limit',createRunRouter({databaseContext,maxActiveRuns:1,maxActiveTasks:100}));
  app.use('/api/v1/task-limit',createRunRouter({databaseContext,maxActiveRuns:10,maxActiveTasks:2}));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:{code:error.code||'ERROR',message:error.message}}));
  server=app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/runs';
  const cookie='key_session='+userId+'.'+secret;
  const headers={cookie,origin:'http://localhost:5173','content-type':'application/json'};
  const idempotencyKey='run-ci-'+randomUUID();

  const autoIdempotencyKey='auto-run-ci-'+randomUUID();
  const autoPayload={workspaceId,objective:'Research and synthesize a verified comparison.',providerConnectionId:plannerConnectionId,modelId:'openai/gpt-4o-mini',concurrency:3};
  const autoCreated=await fetch(base+'/auto',{method:'POST',headers:{...headers,'idempotency-key':autoIdempotencyKey},body:JSON.stringify(autoPayload)});
  assert.equal(autoCreated.status,201);
  const autoBody=await autoCreated.json();
  assert.equal(autoBody.planning,true);
  assert.equal(autoBody.tasks.length,1);
  assert.equal(autoBody.tasks[0].task_key,'__objective_plan__');
  assert.equal(autoBody.tasks[0].status,'ready');
  const autoDuplicate=await fetch(base+'/auto',{method:'POST',headers:{...headers,'idempotency-key':autoIdempotencyKey},body:JSON.stringify(autoPayload)});
  assert.equal(autoDuplicate.status,200);
  assert.equal((await autoDuplicate.json()).run.id,autoBody.run.id);

  const payload={
   workspaceId,objective:'Create a verified research summary.',concurrency:3,
   tasks:[
    {key:'research',title:'Research sources',instructions:'Find primary sources.',dependsOn:[]},
    {key:'synthesis',title:'Synthesize findings',instructions:'Use the research task output.',dependsOn:['research']}
   ]
  };
  const created=await fetch(base,{method:'POST',headers:{...headers,'idempotency-key':idempotencyKey},body:JSON.stringify(payload)});
  assert.equal(created.status,201);
  const createdBody=await created.json();
  assert.equal(createdBody.run.status,'queued');
  assert.equal(createdBody.tasks.length,2);
  const storedRun=await admin.query('SELECT input FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,createdBody.run.id]);
  assert.equal(storedRun.rows[0].input.concurrency,3);
  assert.deepEqual(createdBody.tasks.map((task)=>task.status).sort(),['pending','ready']);

  const duplicate=await fetch(base,{method:'POST',headers:{...headers,'idempotency-key':idempotencyKey},body:JSON.stringify(payload)});
  assert.equal(duplicate.status,200);
  const duplicateBody=await duplicate.json();
  assert.equal(duplicateBody.reused,true);
  assert.equal(duplicateBody.run.id,createdBody.run.id);

  const runLimited=await fetch(base.replace('/runs','/run-limit'),{method:'POST',headers,body:JSON.stringify({...payload,objective:'Run quota check.',tasks:[{key:'one',title:'One'}]})});
  assert.equal(runLimited.status,429);
  assert.equal((await runLimited.json()).error.code,'WORKSPACE_ACTIVE_RUN_LIMIT');

  const taskLimited=await fetch(base.replace('/runs','/task-limit'),{method:'POST',headers,body:JSON.stringify({...payload,objective:'Task quota check.',tasks:[{key:'one',title:'One'}]})});
  assert.equal(taskLimited.status,429);
  assert.equal((await taskLimited.json()).error.code,'WORKSPACE_ACTIVE_TASK_LIMIT');

  const invalidConcurrency=await fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,objective:'Invalid concurrency.',concurrency:9,tasks:[{key:'one',title:'One'}]})});
  assert.equal(invalidConcurrency.status,400);
  assert.equal((await invalidConcurrency.json()).error.code,'INVALID_CONCURRENCY');

  const cycle=await fetch(base,{method:'POST',headers,body:JSON.stringify({
   workspaceId,objective:'Invalid cyclic tasks.',
   tasks:[
    {key:'a',title:'A',dependsOn:['b']},
    {key:'b',title:'B',dependsOn:['a']}
   ]
  })});
  assert.equal(cycle.status,400);
  assert.equal((await cycle.json()).error.code,'DEPENDENCY_CYCLE');

  const foreign=await fetch(base+'?workspaceId='+otherWorkspaceId,{headers:{cookie}});
  assert.equal(foreign.status,403);

  const list=await fetch(base+'?workspaceId='+workspaceId,{headers:{cookie}});
  assert.equal(list.status,200);
  const listBody=await list.json();
  assert.equal(listBody.runs[0].result,null);

  const detail=await fetch(base+'/'+createdBody.run.id+'?workspaceId='+workspaceId,{headers:{cookie}});
  assert.equal(detail.status,200);
  const detailBody=await detail.json();
  assert.equal(detailBody.tasks.length,2);
  assert.equal(detailBody.tasks.find((task)=>task.task_key==='synthesis').dependencies.length,1);

  const controller=new AbortController();
  const stream=await fetch(base+'/'+createdBody.run.id+'/events?workspaceId='+workspaceId,{headers:{cookie},signal:controller.signal});
  assert.equal(stream.status,200);
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  const reader=stream.body.getReader();
  let streamed='';
  for(let i=0;i<5&&!streamed.includes('run.queued');i++) {
   const part=await reader.read();
   if(part.done) break;
   streamed+=new TextDecoder().decode(part.value);
  }
  assert.match(streamed,/run\.queued/);
  await reader.cancel().catch(()=>{});
  controller.abort();

  const cancelled=await fetch(base+'/'+createdBody.run.id+'/cancel',{method:'POST',headers,body:JSON.stringify({workspaceId})});
  assert.equal(cancelled.status,200);
  const final=await fetch(base+'/'+createdBody.run.id+'?workspaceId='+workspaceId,{headers:{cookie}});
  assert.equal((await final.json()).run.status,'cancelled');
 } finally {
  if(server) await new Promise(resolve=>server.close(resolve));
  if(runtime) await runtime.end();
  await admin.query('DELETE FROM audit_logs WHERE workspace_id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
  await admin.query('DELETE FROM runs WHERE workspace_id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
  await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
  await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);
  await admin.end();
 }
});
