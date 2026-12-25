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
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1,executionContext:{project:{name:'K.E.Y context fixture'}}},project_id:null}],rowCount:1};
   if(sql.startsWith('SELECT status,project_id,input FROM runs')) return {rows:[{status:'running',project_id:null}],rowCount:1};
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
 let receivedExecutionContext;
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:async({task})=>{receivedSkills=task.skills;receivedExecutionContext=task.executionContext;return {text:'Review complete.'};},
  findCandidates:async()=>[],
  leaseDurationMs:60000,
  heartbeatIntervalMs:30000
 });
 const completed=await worker.processCandidate({userId,workspaceId,runId});
 assert.equal(completed,true);
 assert.equal(receivedSkills.length,1);
 assert.equal(receivedSkills[0].name,'code-review');
 assert.equal(receivedSkills[0].manifest_content,skillContent);
 assert.deepEqual(receivedExecutionContext,{project:{name:'K.E.Y context fixture'}});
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


test('worker expands a validated objective plan into a workspace-scoped DAG and routes to matching agents',async()=>{
 const statements=[];
 const taskRow={
  id:'planner-task',task_key:'__objective_plan__',title:'Plan objective',instructions:'Return a plan.',
  input:{taskType:'objective_planner',modelId:'planner-model'},assigned_agent_id:null,
  assigned_provider_connection_id:'planner-connection',status:'ready'
 };
 const plan={version:1,tasks:[
  {key:'research',title:'Research',instructions:'Collect evidence.',dependsOn:[],requiredCapabilities:['research'],complexity:'high'},
  {key:'analysis',title:'Analyze',instructions:'Analyze research.',dependsOn:['research'],requiredCapabilities:['analysis'],complexity:'medium'},
  {key:'review',title:'Independent review',instructions:'Challenge the analysis.',dependsOn:['analysis'],requiredCapabilities:['verification'],complexity:'high',teamRequired:true},
  {key:'final_synthesis',title:'Final deliverable',instructions:'Combine all validated work into the final result.',dependsOn:['review'],requiredCapabilities:['synthesis'],complexity:'high'}
 ]};
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status FROM runs')) return {rows:[{status:'queued'}],rowCount:1};
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:2},project_id:null}],rowCount:1};
   if(sql.startsWith('SELECT status,project_id,input FROM runs')) return {rows:[{status:'running',project_id:null}],rowCount:1};
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'planner-lease'}],rowCount:1};
   if(sql.startsWith('SELECT status,attempt_count,max_attempts,lease_token FROM run_tasks')) return {rows:[{status:'running',attempt_count:1,max_attempts:2,lease_token:'planner-lease'}],rowCount:1};
   if(sql.startsWith('SELECT a.id,a.name,a.role,a.provider_connection_id,a.model_id,a.capability_tags')) return {rows:[
    {id:'research-agent',provider_connection_id:'research-provider',model_id:'research-model',capability_tags:['research','web_search']},
    {id:'analysis-agent',provider_connection_id:'analysis-provider',model_id:'analysis-model',capability_tags:['analysis']},
    {id:'team-planner',role:'planner',provider_connection_id:'team-planner-provider',model_id:'planner-v2',capability_tags:[],configuration:{}},
    {id:'team-executor',role:'executor',provider_connection_id:'team-executor-provider',model_id:'executor-v2',capability_tags:[],configuration:{}},
    {id:'team-critic',role:'critic',provider_connection_id:'team-critic-provider',model_id:'critic-v2',capability_tags:[],configuration:{}},
    {id:'team-synth',role:'synthesizer',provider_connection_id:'team-synth-provider',model_id:'synth-v2',capability_tags:[],configuration:{}},
    {id:'team-arbiter',role:'arbiter',provider_connection_id:'team-arbiter-provider',model_id:'arbiter-v2',capability_tags:[],configuration:{}}
   ],rowCount:7};
   if(sql.includes('SELECT COUNT(*) FILTER')) return {rows:[{open:4,failed:0}],rowCount:1};
   return {rows:[],rowCount:1};
  }
 };
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:async()=>({text:JSON.stringify(plan),provider:'openai',model:'planner-model'}),
  findCandidates:async()=>[],
  leaseDurationMs:60000,heartbeatIntervalMs:30000
 });
 const processed=await worker.processCandidate({userId:'user-1',workspaceId:'workspace-1',runId:'run-1'});
 assert.equal(processed,true);
 const inserts=statements.filter(entry=>entry.sql.startsWith('INSERT INTO run_tasks'));
 assert.equal(inserts.length,4);
 assert.deepEqual(inserts.map(entry=>({key:entry.params[3],agent:entry.params[7],provider:entry.params[8],input:entry.params[9]})),[
  {key:'research',agent:'research-agent',provider:'research-provider',input:{maxSharedContextTokens:2500,modelId:'research-model',maxSharedContextTokens:2500,agentRole:'worker',agentName:'Specialist',agentInstructions:'',fallbackRoutes:[],requiredCapabilities:['research'],complexity:'high',teamRecommended:false,teamSelected:false,autoRouted:true,routingSource:'workspace_agent_capabilities',plannerProviderConnectionId:'planner-connection',routingStrategy:'balanced'}},
  {key:'analysis',agent:'analysis-agent',provider:'analysis-provider',input:{maxSharedContextTokens:2500,modelId:'analysis-model',maxSharedContextTokens:2500,agentRole:'worker',agentName:'Specialist',agentInstructions:'',fallbackRoutes:[],requiredCapabilities:['analysis'],complexity:'medium',teamRecommended:false,teamSelected:false,autoRouted:true,routingSource:'workspace_agent_capabilities',plannerProviderConnectionId:'planner-connection',routingStrategy:'balanced'}},
  {key:'review',agent:null,provider:'team-planner-provider',input:{maxSharedContextTokens:2500,modelId:'planner-v2',maxSharedContextTokens:2500,agentRole:'worker',agentName:'Specialist',agentInstructions:'',fallbackRoutes:[],requiredCapabilities:['verification'],complexity:'high',teamRecommended:false,teamSelected:true,taskType:'agent_team',agentTeam:{
   planner:{role:'planner',providerConnectionId:'team-planner-provider',modelId:'planner-v2',maxSharedContextTokens:2500,agentRole:'worker',agentName:'Specialist',agentInstructions:'',instructions:''},
   executor:{role:'executor',providerConnectionId:'team-executor-provider',modelId:'executor-v2',instructions:''},
   critics:[{role:'critic-1',providerConnectionId:'team-critic-provider',modelId:'critic-v2',instructions:''}],
   synthesizer:{role:'synthesizer',providerConnectionId:'team-synth-provider',modelId:'synth-v2',instructions:''},
   arbiter:{role:'arbiter',providerConnectionId:'team-arbiter-provider',modelId:'arbiter-v2',instructions:''},
   maxRounds:1,sharedContext:''
  },autoRouted:true,routingSource:'workspace_agent_team_roles',plannerProviderConnectionId:'planner-connection',routingStrategy:'balanced'}},
  {key:'final_synthesis',agent:null,provider:'planner-connection',input:{maxSharedContextTokens:2500,modelId:'planner-model',maxSharedContextTokens:4000,agentRole:'worker',agentName:'Specialist',agentInstructions:'',fallbackRoutes:[],requiredCapabilities:['synthesis'],complexity:'high',teamRecommended:false,teamSelected:false,autoRouted:true,routingSource:'workspace_agent_capabilities',plannerProviderConnectionId:'planner-connection',routingStrategy:'balanced'}}
 ]);
 assert.equal(statements.filter(entry=>entry.sql.startsWith('INSERT INTO run_task_dependencies')).length,3);
 assert.ok(statements.some(entry=>entry.params?.includes('run.plan_created')));
});

test('worker schedules one bounded correction attempt for an invalid objective plan',async()=>{
 const statements=[];
 const taskRow={id:'planner-task',task_key:'__objective_plan__',title:'Plan objective',instructions:'Return a plan.',input:{taskType:'objective_planner',modelId:'planner-model'},assigned_provider_connection_id:'planner-connection'};
 const db={
  async query(sql,params){
   statements.push({sql,params});
   if(sql.startsWith('SELECT status FROM runs')) return {rows:[{status:'queued'}],rowCount:1};
   if(sql.startsWith('SELECT status,input,project_id FROM runs')) return {rows:[{status:'queued',input:{concurrency:1},project_id:null}],rowCount:1};
   if(sql.startsWith('SELECT status,project_id,input FROM runs')) return {rows:[{status:'running',project_id:null}],rowCount:1};
   if(sql.includes('SELECT COUNT(*)::int AS count FROM run_tasks')) return {rows:[{count:0}],rowCount:1};
   if(sql.startsWith('UPDATE run_tasks SET status=CASE')) return {rows:[],rowCount:0};
   if(sql.includes('SELECT t.* FROM run_tasks t')) return {rows:[taskRow],rowCount:1};
   if(sql.includes('SELECT p.task_key,p.title')) return {rows:[],rowCount:0};
   if(sql.startsWith("UPDATE run_tasks SET status='running'")) return {rows:[{attempt_count:1,max_attempts:2,lease_token:'planner-lease'}],rowCount:1};
   if(sql.startsWith('SELECT status,attempt_count,max_attempts,lease_token FROM run_tasks')) return {rows:[{status:'running',attempt_count:1,max_attempts:2,lease_token:'planner-lease'}],rowCount:1};
   return {rows:[],rowCount:1};
  }
 };
 const worker=createTaskWorker({
  databaseContext:{withWorkspaceTransaction:async(_user,_workspace,operation)=>operation(db)},
  executeTask:async()=>({text:JSON.stringify({version:1,tasks:[
   {key:'a',title:'A',instructions:'A',dependsOn:['b']},
   {key:'b',title:'B',instructions:'B',dependsOn:['a']}
  ]})}),
  findCandidates:async()=>[],leaseDurationMs:60000,heartbeatIntervalMs:30000
 });
 const processed=await worker.processCandidate({userId:'user-1',workspaceId:'workspace-1',runId:'run-1'});
 assert.equal(processed,true);
 assert.equal(statements.some(entry=>entry.sql.startsWith('INSERT INTO run_tasks')),false);
 assert.ok(statements.some(entry=>entry.params?.includes('run.plan_retry_scheduled')));
 assert.ok(statements.some(entry=>entry.sql.includes("next_attempt_at=now()+")));
 assert.equal(statements.some(entry=>entry.sql.includes("UPDATE runs SET status='failed'")),false);
});
