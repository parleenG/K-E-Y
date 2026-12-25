import test from 'node:test';
import assert from 'node:assert/strict';
import {createTaskWorker,retryDelayMs} from '../src/workers/task-worker.js';
test('retry delay is bounded exponential backoff',()=>{assert.deepEqual([1,2,3,99].map(retryDelayMs),[500,1000,2000,30000]);});
test('worker refuses to start without real candidate and execution adapters',()=>{
 assert.throws(()=>createTaskWorker(),/executeTask adapter/);
 assert.throws(()=>createTaskWorker({executeTask:async()=>null}),/findCandidates service query/);
});

test('worker loads active skill assignments by workspace and agent before execution', async () => {
 const workspaceId='workspace-1';
 const userId='user-1';
 const runId='run-1';
 const agentId='agent-1';
 const skillContent='---\\nname: code-review\\ndescription: Reviews code safely.\\n---\\nReview correctness and security.';
 const statements=[];
 let runStatusReads=0;
 const taskRow={
  id:'task-1',task_key:'review',title:'Review change',instructions:'Review the change.',
  input:{},assigned_agent_id:agentId,assigned_provider_connection_id:'provider-1',status:'ready'
 };
 const skillRow={name:'code-review',description:'Reviews code safely.',manifest_content:skillContent};
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1},project_id:null}],rowCount:1};
   if(sql.startsWith('SELECT status,project_id FROM runs')) return {rows:[{status:'running',project_id:null}],rowCount:1};
   if(sql.startsWith('SELECT status FROM runs')) {
    runStatusReads+=1;
    return {rows:[{status:runStatusReads===1?'queued':'running'}],rowCount:1};
   }
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.includes('FROM public.agent_skill_assignments')) return {rows:[skillRow],rowCount:1};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'lease-1'}],rowCount:1};
   if(sql.startsWith('SELECT status,attempt_count,max_attempts,lease_token FROM run_tasks')) return {rows:[{status:'running',attempt_count:1,max_attempts:2,lease_token:'lease-1'}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=$3,result=$4')) return {rows:[],rowCount:1};
   if(sql.includes('SELECT COUNT(*) FILTER')) return {rows:[{open:0,failed:0}],rowCount:1};
   if(sql.includes('SELECT task_key,title,status,attempt_count FROM run_tasks')) return {rows:[{task_key:'review',title:'Review change',status:'completed',attempt_count:1}],rowCount:1};
   return {rows:[],rowCount:1};
  }
 };
 let receivedSkills;
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:async({task})=>{receivedSkills=task.skills;return {text:'Review complete.'};},
  findCandidates:async()=>[],
  leaseDurationMs:60000,
  heartbeatIntervalMs:30000
 });
 const completed=await worker.processCandidate({userId,workspaceId,runId});
 assert.equal(completed,true);
 assert.equal(receivedSkills.length,1);
 assert.equal(receivedSkills[0].name,'code-review');
 assert.equal(receivedSkills[0].manifest_content,skillContent);
 const skillQuery=statements.find((entry)=>entry.sql.includes('FROM public.agent_skill_assignments'));
 assert.ok(skillQuery);
 assert.deepEqual(skillQuery.params,[workspaceId,agentId]);
 assert.match(skillQuery.sql,/a.status='active'/);
 assert.match(skillQuery.sql,/e.status='saved'/);
});


test('worker aborts provider execution when lease ownership is lost', async () => {
 const statements=[];
 const taskRow={
  id:'task-lease-loss',task_key:'research',title:'Research',instructions:'Research safely.',
  input:{},assigned_agent_id:null,assigned_provider_connection_id:'provider-1',status:'ready'
 };
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status FROM runs')) return {rows:[{status:'queued'}],rowCount:1};
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1},project_id:null}],rowCount:1};
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'lease-lost'}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET lease_until=')) return {rows:[],rowCount:0};
   return {rows:[],rowCount:1};
  }
 };
 let providerAborted=false;
 let settled=false;
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:({signal})=>new Promise((_resolve,reject)=>{
   // Keep the test event loop alive long enough for the worker's unref'd heartbeat interval to fire.
   const holdEventLoop=setTimeout(()=>{
    if(!signal.aborted) reject(new Error('Expected lease renewal to fail before timeout.'));
   },30);
   signal.addEventListener('abort',()=>{
    clearTimeout(holdEventLoop);
    providerAborted=true;
    reject(Object.assign(new Error('Cancelled after lease loss.'),{name:'AbortError',code:'TASK_CANCELLED'}));
   },{once:true});
   if(signal.aborted) {
    clearTimeout(holdEventLoop);
    providerAborted=true;
    reject(Object.assign(new Error('Cancelled after lease loss.'),{name:'AbortError',code:'TASK_CANCELLED'}));
   }
  }),
  findCandidates:async()=>[],
  releaseCandidate:async()=>{},
  leaseDurationMs:100,
  heartbeatIntervalMs:5,
  cancellationPollIntervalMs:1000,
  logger:{error(){}}
 });
 const processed=await worker.processCandidate({userId:'user-1',workspaceId:'workspace-1',runId:'run-1'});
 settled=statements.some(({sql})=>sql.includes("UPDATE run_tasks SET status=$3,result=$4"));
 assert.equal(processed,true);
 assert.equal(providerAborted,true);
 assert.equal(settled,false,'a worker that lost its lease must not settle the task');
 assert.equal(statements.some(({sql})=>sql.startsWith('UPDATE run_tasks SET lease_until=')),true);
});


test('worker aborts provider execution when lease renewal cannot be confirmed', async () => {
 const statements=[];
 const taskRow={
  id:'task-lease-db-error',task_key:'research',title:'Research',instructions:'Research safely.',
  input:{},assigned_agent_id:null,assigned_provider_connection_id:'provider-1',status:'ready'
 };
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status FROM runs')) return {rows:[{status:'queued'}],rowCount:1};
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1},project_id:null}],rowCount:1};
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'lease-db-error'}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET lease_until=')) throw Object.assign(new Error('database temporarily unavailable'),{code:'ECONNRESET'});
   return {rows:[],rowCount:1};
  }
 };
 let providerAborted=false;
 let settled=false;
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:({signal})=>new Promise((_resolve,reject)=>{
   const holdEventLoop=setTimeout(()=>{
    if(!signal.aborted) reject(new Error('Expected lease renewal failure before timeout.'));
   },30);
   const abort=()=>{
    clearTimeout(holdEventLoop);
    providerAborted=true;
    reject(Object.assign(new Error('Cancelled after lease renewal failure.'),{name:'AbortError',code:'TASK_CANCELLED'}));
   };
   signal.addEventListener('abort',abort,{once:true});
   if(signal.aborted) abort();
  }),
  findCandidates:async()=>[],
  releaseCandidate:async()=>{},
  leaseDurationMs:100,
  heartbeatIntervalMs:5,
  cancellationPollIntervalMs:1000,
  logger:{error(){}}
 });
 const processed=await worker.processCandidate({userId:'user-1',workspaceId:'workspace-1',runId:'run-1'});
 settled=statements.some(({sql})=>sql.includes("UPDATE run_tasks SET status=$3,result=$4"));
 assert.equal(processed,true);
 assert.equal(providerAborted,true);
 assert.equal(settled,false,'a worker without confirmed lease renewal must not settle the task');
 assert.equal(statements.some(({sql})=>sql.startsWith('UPDATE run_tasks SET lease_until=')),true);
});


test('worker shutdown aborts active provider execution without settling the task', async () => {
 const statements=[];
 const taskRow={
  id:'task-shutdown',task_key:'research',title:'Research',instructions:'Research safely.',
  input:{},assigned_agent_id:null,assigned_provider_connection_id:'provider-1',status:'ready'
 };
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status FROM runs')) return {rows:[{status:'queued'}],rowCount:1};
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1},project_id:null}],rowCount:1};
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'lease-shutdown'}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET lease_until=')) return {rows:[{id:taskRow.id}],rowCount:1};
   return {rows:[],rowCount:1};
  }
 };
 let providerAborted=false;
 let announceStarted;
 const started=new Promise(resolve=>{announceStarted=resolve;});
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:({signal})=>new Promise((_resolve,reject)=>{
   const holdEventLoop=setTimeout(()=>reject(new Error('Shutdown did not abort active execution.')),100);
   announceStarted();
   const abort=()=>{
    clearTimeout(holdEventLoop);
    providerAborted=true;
    reject(Object.assign(new Error('Worker is shutting down.'),{name:'AbortError',code:'TASK_CANCELLED'}));
   };
   signal.addEventListener('abort',abort,{once:true});
   if(signal.aborted) abort();
  }),
  findCandidates:async()=>[],
  releaseCandidate:async()=>{},
  leaseDurationMs:1000,
  heartbeatIntervalMs:500,
  cancellationPollIntervalMs:1000,
  logger:{error(){}}
 });
 const pending=worker.processCandidate({userId:'user-1',workspaceId:'workspace-1',runId:'run-1'});
 await started;
 worker.stop();
 const processed=await pending;
 assert.equal(processed,true);
 assert.equal(providerAborted,true);
 assert.equal(statements.some(({sql})=>sql.includes("UPDATE run_tasks SET status=$3,result=$4")),false);
});
