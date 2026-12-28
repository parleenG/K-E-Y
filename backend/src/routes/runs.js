import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction,withWorkspaceTransaction } from '../db/pool.js';
import { objectivePlanPrompt } from '../workers/objective-planner.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_RUNS=['queued','planning','running','waiting_approval','verifying'];
function asyncRoute(fn) { return (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next); }
function apiError(status,code,message) { const error=new Error(message);error.status=status;error.code=code;return error; }
function validateWorkspace(value) {
  if(typeof value!=='string'||!UUID.test(value)) throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');
}
function validateDag(tasks) {
  const byKey=new Map(tasks.map((task)=>[task.key,task]));
  const indegree=new Map(tasks.map((task)=>[task.key,0]));
  const children=new Map(tasks.map((task)=>[task.key,[]]));
  for(const task of tasks) {
    const seen=new Set();
    for(const dependency of task.dependsOn) {
      if(!byKey.has(dependency)) throw apiError(400,'INVALID_DEPENDENCY','A task references a dependency that does not exist.');
      if(dependency===task.key||seen.has(dependency)) throw apiError(400,'INVALID_DEPENDENCY','Task dependencies must be unique and cannot reference themselves.');
      seen.add(dependency);
      indegree.set(task.key,indegree.get(task.key)+1);
      children.get(dependency).push(task.key);
    }
  }
  const queue=[...indegree.entries()].filter(([,degree])=>degree===0).map(([key])=>key);
  let visited=0;
  while(queue.length) {
    const key=queue.shift();visited++;
    for(const child of children.get(key)) {
      indegree.set(child,indegree.get(child)-1);
      if(indegree.get(child)===0) queue.push(child);
    }
  }
  if(visited!==tasks.length) throw apiError(400,'DEPENDENCY_CYCLE','Task dependencies contain a cycle.');
}
const CREDENTIAL_LIKE_PATTERNS=[
  /sk-(?:ant-)?[A-Za-z0-9_-]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /xox[baprs]-[A-Za-z0-9-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /Bearer\s+[A-Za-z0-9._~-]{20,}/i
];
function containsCredentialLikeText(value) {
  return typeof value==='string'&&CREDENTIAL_LIKE_PATTERNS.some((pattern)=>pattern.test(value));
}
function normalizeAgentTeamMember(raw,role) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw apiError(400,'INVALID_AGENT_TEAM','Agent team member configuration is invalid.');
  const providerConnectionId=raw.providerConnectionId;
  const modelId=typeof raw.modelId==='string'?raw.modelId.trim():'';
  const instructions=typeof raw.instructions==='string'?raw.instructions:'';
  if(typeof providerConnectionId!=='string'||!UUID.test(providerConnectionId)) throw apiError(400,'INVALID_AGENT_TEAM','Every team role must use a valid workspace provider connection.');
  if(!modelId||modelId.length>200||containsCredentialLikeText(modelId)) throw apiError(400,'INVALID_AGENT_TEAM','Every team role must specify a valid model ID, not a credential.');
  if(instructions.length>4000) throw apiError(400,'INVALID_AGENT_TEAM','Team role instructions exceed the 4,000 character limit.');
  if(containsCredentialLikeText(instructions)) throw apiError(400,'INVALID_AGENT_TEAM','Credential-like text is not allowed in team role instructions. Use a workspace provider connection instead.');
  return {role,providerConnectionId,modelId,instructions};
}
export function normalizeAgentTeamConfig(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw apiError(400,'INVALID_AGENT_TEAM','Agent team configuration is required.');
  if(!Array.isArray(value.critics)||value.critics.length<1||value.critics.length>3) throw apiError(400,'INVALID_AGENT_TEAM','An agent team requires between 1 and 3 critics.');
  const maxRounds=value.maxRounds===undefined?1:value.maxRounds;
  if(!Number.isInteger(maxRounds)||maxRounds<0||maxRounds>2) throw apiError(400,'INVALID_AGENT_TEAM','Agent team revision rounds must be between 0 and 2.');
  const sharedContext=value.sharedContext===undefined?'':value.sharedContext;
  if(typeof sharedContext!=='string') throw apiError(400,'INVALID_AGENT_TEAM','Shared team context must be text.');
  if(sharedContext.length>8000) throw apiError(400,'INVALID_AGENT_TEAM','Shared team context exceeds the 8 KB limit.');
  if(containsCredentialLikeText(sharedContext)) throw apiError(400,'INVALID_AGENT_TEAM','Credential-like text is not allowed in shared team context. Use a workspace provider connection instead.');
  const team={
    planner:normalizeAgentTeamMember(value.planner,'planner'),
    executor:normalizeAgentTeamMember(value.executor,'executor'),
    critics:value.critics.map((member,index)=>normalizeAgentTeamMember(member,'critic-'+(index+1))),
    synthesizer:normalizeAgentTeamMember(value.synthesizer,'synthesizer'),
    arbiter:normalizeAgentTeamMember(value.arbiter,'arbiter'),
    maxRounds,
    sharedContext
  };
  if(JSON.stringify(team).length>24000) throw apiError(400,'INVALID_AGENT_TEAM','Agent team configuration exceeds the size limit.');
  return team;
}

export function normalizeTasks(raw) {
  if(!Array.isArray(raw)||raw.length<1||raw.length>30) throw apiError(400,'INVALID_TASKS','A run must contain between 1 and 30 tasks.');
  const keys=new Set();
  return raw.map((task,index)=>{
    const key=typeof task?.key==='string'?task.key.trim():'';
    const title=typeof task?.title==='string'?task.title.trim():'';
    const instructions=typeof task?.instructions==='string'?task.instructions:'';
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(key)||keys.has(key)) throw apiError(400,'INVALID_TASK_KEY','Task keys must be unique and contain only letters, numbers, underscores or hyphens.');
    keys.add(key);
    if(!title||title.length>200||instructions.length>50000) throw apiError(400,'INVALID_TASK','Task title or instructions are invalid.');
    const assignedAgentId=task.assignedAgentId||null;
    if(assignedAgentId&&!UUID.test(assignedAgentId)) throw apiError(400,'INVALID_AGENT','Assigned agent ID is invalid.');
    const dependsOn=Array.isArray(task.dependsOn)?task.dependsOn:[];
    if(dependsOn.length>30||dependsOn.some((value)=>typeof value!=='string')) throw apiError(400,'INVALID_DEPENDENCY','Task dependency list is invalid.');
    let input=task.input&&typeof task.input==='object'&&!Array.isArray(task.input)?{...task.input}:{};
    if(JSON.stringify(input).length>50000) throw apiError(400,'TASK_INPUT_TOO_LARGE','Task input is too large.');
    const agentTeam=input.taskType==='agent_team'?normalizeAgentTeamConfig(input.agentTeam):null;
    if(agentTeam&&instructions.length>8000) throw apiError(400,'INVALID_AGENT_TEAM','Agent-team task instructions exceed the 8,000 character limit.');
    if(agentTeam&&(containsCredentialLikeText(instructions)||containsCredentialLikeText(title))) throw apiError(400,'INVALID_AGENT_TEAM','Credential-like text is not allowed in agent-team task titles or instructions. Use a workspace provider connection instead.');
    if(agentTeam) input={taskType:'agent_team',agentTeam};
    const providerConnectionId=task.providerConnectionId||agentTeam?.planner.providerConnectionId||null;
    if(providerConnectionId&&!UUID.test(providerConnectionId)) throw apiError(400,'INVALID_PROVIDER','Provider connection ID is invalid.');
    const modelId=typeof task.modelId==='string'&&task.modelId.trim()?task.modelId.trim():agentTeam?.planner.modelId||'';
    if(modelId.length>200) throw apiError(400,'INVALID_MODEL','Model ID is too long.');
    return {key,title,instructions,assignedAgentId,providerConnectionId,modelId,dependsOn,input,position:index};
  });
}
function runSummary(row) {
  return {id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,sessionId:row.chat_session_id||null,objective:row.objective,status:row.status,
    result:row.result,createdAt:row.created_at,updatedAt:row.updated_at,startedAt:row.started_at,completedAt:row.completed_at};
}

function positiveLimit(value,fallback,maximum) { const parsed=Number(value);return Number.isInteger(parsed)&&parsed>=1&&parsed<=maximum?parsed:fallback; }

export function createRunRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction},maxActiveRuns=positiveLimit(process.env.KEY_MAX_ACTIVE_RUNS_PER_WORKSPACE,5,1000),maxActiveTasks=positiveLimit(process.env.KEY_MAX_ACTIVE_TASKS_PER_WORKSPACE,100,10000)}={}) {
  const router=Router();
  const activeRunLimit=positiveLimit(maxActiveRuns,5,1000);
  const activeTaskLimit=positiveLimit(maxActiveTasks,100,10000);
  const authenticate=createAuthMiddleware({production,databaseContext});
  function checkOrigin(req) {
    const origin=req.get('origin');
    if((production&&!origin)||(origin&&!(Array.isArray(webOrigin)?webOrigin.includes(origin):origin===webOrigin))) throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');
  }

  router.get('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const runs=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        'SELECT id,workspace_id,project_id,chat_session_id,objective,status,NULL::jsonb AS result,created_at,updated_at,started_at,completed_at FROM runs WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 20',
        [workspaceId]
      );
      return result.rows;
    });
    res.setHeader('Cache-Control','no-store');
    return res.json({runs:runs.map(runSummary)});
  }));

  // Create a run whose DAG is generated and validated by the backend worker.
  router.post('/auto',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,projectId=null,chatSessionId=null,objective,providerConnectionId,modelId,idempotencyKey=null}=req.body||{};
    const rawContext=req.body?.context&&typeof req.body.context==='object'&&!Array.isArray(req.body.context)?req.body.context:{};
    const executionContext={
      project:rawContext.project&&typeof rawContext.project==='object'?{
        name:typeof rawContext.project.name==='string'?rawContext.project.name.slice(0,160):'',
        description:typeof rawContext.project.description==='string'?rawContext.project.description.slice(0,3000):''
      }:null,
      attachments:Array.isArray(rawContext.attachments)?rawContext.attachments.slice(0,5).map(item=>({
        name:typeof item?.name==='string'?item.name.slice(0,160):'Attachment',
        content:typeof item?.content==='string'?item.content.slice(0,3000):''
      })):[],
      buildTarget:rawContext.buildTarget&&typeof rawContext.buildTarget==='object'?{
        title:typeof rawContext.buildTarget.title==='string'?rawContext.buildTarget.title.slice(0,160):'',
        currentVersion:Number.isInteger(rawContext.buildTarget.currentVersion)?rawContext.buildTarget.currentVersion:1,
        htmlDoc:typeof rawContext.buildTarget.htmlDoc==='string'?rawContext.buildTarget.htmlDoc.slice(0,25000):'',
        sourceFiles:Array.isArray(rawContext.buildTarget.sourceFiles)?rawContext.buildTarget.sourceFiles.slice(0,5).map(file=>({
          path:typeof file?.path==='string'?file.path.slice(0,180):'',
          content:typeof file?.content==='string'?file.content.slice(0,2000):''
        })): []
      }:null
    };
    if(Buffer.byteLength(JSON.stringify(executionContext),'utf8')>60000) throw apiError(400,'EXECUTION_CONTEXT_TOO_LARGE','Project and attachment context exceeds the 60 KB planning limit.');
    if(containsCredentialLikeText(JSON.stringify(executionContext))) throw apiError(400,'EXECUTION_CONTEXT_CONTAINS_SECRET','Credential-like content cannot be included in an orchestration run. Remove secrets before continuing.');
    const concurrency=Number(req.body?.concurrency??2);
    validateWorkspace(workspaceId);
    if(typeof objective!=='string'||!objective.trim()||objective.length>10000) throw apiError(400,'INVALID_OBJECTIVE','A non-empty objective up to 10,000 characters is required.');
    if(containsCredentialLikeText(objective)) throw apiError(400,'OBJECTIVE_CONTAINS_SECRET','Credential-like content cannot be included in an orchestration objective.');
    if(typeof providerConnectionId!=='string'||!UUID.test(providerConnectionId)) throw apiError(400,'INVALID_PROVIDER','Choose a connected workspace provider for objective planning.');
    if(typeof modelId!=='string'||! /^[a-zA-Z0-9._:/-]{1,200}$/.test(modelId)||containsCredentialLikeText(modelId)) throw apiError(400,'INVALID_MODEL','Choose a valid planner model ID.');
    if(!Number.isInteger(concurrency)||concurrency<1||concurrency>8) throw apiError(400,'INVALID_CONCURRENCY','Concurrency must be an integer between 1 and 8.');
    if(projectId!==null&&!UUID.test(projectId)) throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
    if(chatSessionId!==null&&(typeof chatSessionId!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(chatSessionId))) throw apiError(400,'INVALID_SESSION_ID','Chat session ID is invalid.');
    const routingStrategy=['cost','balanced','quality'].includes(req.body?.routingStrategy)?req.body.routingStrategy:'balanced';
    const headerKey=req.get('idempotency-key');
    const idem=typeof (headerKey||idempotencyKey)==='string'?(headerKey||idempotencyKey).trim():null;
    if(idem&&(!/^[a-zA-Z0-9._:-]{8,128}$/.test(idem))) throw apiError(400,'INVALID_IDEMPOTENCY_KEY','Idempotency key must be 8–128 safe characters.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('key:workspace-run-quota:' || $1,0))",[workspaceId]);
      if(idem) {
        const prior=await db.query('SELECT id,workspace_id,project_id,chat_session_id,objective,status,result,created_at,updated_at,started_at,completed_at FROM runs WHERE workspace_id=$1 AND idempotency_key=$2 LIMIT 1',[workspaceId,idem]);
        if(prior.rowCount) {
          const taskRows=await db.query('SELECT id,task_key,title,status,assigned_agent_id,assigned_provider_connection_id,attempt_count,max_attempts FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at ASC',[workspaceId,prior.rows[0].id]);
          return {run:prior.rows[0],tasks:taskRows.rows,reused:true};
        }
      }
      if(projectId) {
        const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);
        if(!project.rowCount) throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
      }
      if(chatSessionId) {
        const session=await db.query('SELECT id FROM chat_sessions WHERE workspace_id=$1 AND owner_user_id=$2 AND id=$3',[workspaceId,req.auth.userId,chatSessionId]);
        if(!session.rowCount) throw apiError(404,'SESSION_NOT_FOUND','Chat session not found in this workspace.');
      }
      const provider=await db.query("SELECT id FROM provider_connections WHERE workspace_id=$1 AND id=$2 AND status='connected'",[workspaceId,providerConnectionId]);
      if(!provider.rowCount) throw apiError(409,'PROVIDER_NOT_READY','The objective planner provider must be connected and validated in this workspace.');
      const activeRunCount=await db.query("SELECT COUNT(*)::int AS count FROM runs WHERE workspace_id=$1 AND status=ANY($2::text[])",[workspaceId,ACTIVE_RUNS]);
      if(activeRunCount.rows[0].count>=activeRunLimit) throw apiError(429,'WORKSPACE_ACTIVE_RUN_LIMIT','This workspace has reached its active run limit.');
      const activeTaskCount=await db.query("SELECT COUNT(*)::int AS count FROM run_tasks t JOIN runs r ON r.workspace_id=t.workspace_id AND r.id=t.run_id WHERE t.workspace_id=$1 AND r.status=ANY($2::text[]) AND t.status=ANY($3::text[])",[workspaceId,ACTIVE_RUNS,['pending','ready','running','waiting_approval','verifying']]);
      if(activeTaskCount.rows[0].count+1>activeTaskLimit) throw apiError(429,'WORKSPACE_ACTIVE_TASK_LIMIT','This workspace has reached its active task limit.');
      const runId=randomUUID(),taskId=randomUUID();
      const run=await db.query(
        'INSERT INTO runs (id,workspace_id,project_id,created_by,objective,status,idempotency_key,input,chat_session_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,workspace_id,project_id,chat_session_id,objective,status,result,created_at,updated_at,started_at,completed_at',
        [runId,workspaceId,projectId,req.auth.userId,objective.trim(),'queued',idem,{taskCount:0,source:'server_planner',concurrency,routingStrategy,planner:{providerConnectionId,modelId},executionContext},chatSessionId]
      );
      await db.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3) ON CONFLICT (workspace_id,run_id) DO NOTHING',[workspaceId,runId,req.auth.userId]);
      await db.query(
        'INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,instructions,status,assigned_provider_connection_id,input,max_attempts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [taskId,workspaceId,runId,'__objective_plan__','Plan objective',objectivePlanPrompt(objective,executionContext),'ready',providerConnectionId,{taskType:'objective_planner',modelId,maxOutputTokens:4096,maxSharedContextTokens:1000},2]
      );
      await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,runId,taskId,'run.planning_started','K.E.Y is interpreting the objective and constructing a dependency-aware execution plan.',{plannerModel:modelId}]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,req.auth.userId,'run.planning_started','run',runId,{plannerModel:modelId}]);
      const tasks=await db.query('SELECT id,task_key,title,status,assigned_agent_id,assigned_provider_connection_id,attempt_count,max_attempts FROM run_tasks WHERE workspace_id=$1 AND run_id=$2',[workspaceId,runId]);
      return {run:run.rows[0],tasks:tasks.rows,reused:false};
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(result.reused?200:201).json({run:runSummary(result.run),tasks:result.tasks,reused:result.reused,planning:true});
  }));

  router.post('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,projectId=null,chatSessionId=null,objective,idempotencyKey=null}=req.body||{};
    const concurrency=Number(req.body?.concurrency??2);
    if(!Number.isInteger(concurrency)||concurrency<1||concurrency>8) throw apiError(400,'INVALID_CONCURRENCY','Concurrency must be an integer between 1 and 8.');
    validateWorkspace(workspaceId);
    if(typeof objective!=='string'||!objective.trim()||objective.length>10000) throw apiError(400,'INVALID_OBJECTIVE','A non-empty objective up to 10,000 characters is required.');
    if(projectId!==null&&!UUID.test(projectId)) throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
    if(chatSessionId!==null&&(typeof chatSessionId!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(chatSessionId))) throw apiError(400,'INVALID_SESSION_ID','Chat session ID is invalid.');
    const tasks=normalizeTasks(req.body?.tasks);
    validateDag(tasks);
    const headerKey=req.get('idempotency-key');
    const idem=typeof (headerKey||idempotencyKey)==='string'?(headerKey||idempotencyKey).trim():null;
    if(idem&&(!/^[a-zA-Z0-9._:-]{8,128}$/.test(idem))) throw apiError(400,'INVALID_IDEMPOTENCY_KEY','Idempotency key must be 8–128 safe characters.');

    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      // Serialize quota checks per workspace so concurrent API instances cannot oversubscribe it.
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('key:workspace-run-quota:' || $1,0))",[workspaceId]);
      if(idem) {
        const prior=await db.query(
          'SELECT id,workspace_id,project_id,chat_session_id,objective,status,result,created_at,updated_at,started_at,completed_at FROM runs WHERE workspace_id=$1 AND idempotency_key=$2 LIMIT 1',
          [workspaceId,idem]
        );
        if(prior.rowCount) {
          const taskRows=await db.query('SELECT id,task_key,title,status,assigned_agent_id,assigned_provider_connection_id,attempt_count,max_attempts FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at ASC',[workspaceId,prior.rows[0].id]);
          return {run:prior.rows[0],tasks:taskRows.rows,reused:true};
        }
      }
      const activeRunCount=await db.query(
        "SELECT COUNT(*)::int AS count FROM runs WHERE workspace_id=$1 AND status=ANY($2::text[])",
        [workspaceId,ACTIVE_RUNS]
      );
      if(activeRunCount.rows[0].count>=activeRunLimit) {
        throw apiError(429,'WORKSPACE_ACTIVE_RUN_LIMIT','This workspace has reached its active run limit. Wait for a run to finish or cancel one before starting another.');
      }
      const activeTaskCount=await db.query(
        "SELECT COUNT(*)::int AS count FROM run_tasks t JOIN runs r ON r.workspace_id=t.workspace_id AND r.id=t.run_id WHERE t.workspace_id=$1 AND r.status=ANY($2::text[]) AND t.status=ANY($3::text[])",
        [workspaceId,ACTIVE_RUNS,['pending','ready','running','waiting_approval','verifying']]
      );
      if(activeTaskCount.rows[0].count+tasks.length>activeTaskLimit) {
        throw apiError(429,'WORKSPACE_ACTIVE_TASK_LIMIT','This workspace has reached its active task limit. Wait for tasks to finish or cancel an active run before starting another.');
      }
      if(projectId) {
        const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);
        if(!project.rowCount) throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
      }
      if(chatSessionId) {
        const session=await db.query('SELECT id FROM chat_sessions WHERE workspace_id=$1 AND owner_user_id=$2 AND id=$3',[workspaceId,req.auth.userId,chatSessionId]);
        if(!session.rowCount) throw apiError(404,'SESSION_NOT_FOUND','Chat session not found in this workspace.');
      }
      const agentIds=[...new Set(tasks.map((task)=>task.assignedAgentId).filter(Boolean))];
      const agents=new Map();
      if(agentIds.length) {
        const found=await db.query('SELECT id,provider_connection_id,status FROM agents WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[workspaceId,agentIds]);
        for(const row of found.rows) agents.set(row.id,row);
        if(agents.size!==agentIds.length) throw apiError(400,'INVALID_AGENT','One or more assigned agents do not belong to this workspace.');
        if(found.rows.some((row)=>row.status==='disabled'||row.status==='paused')) throw apiError(409,'AGENT_UNAVAILABLE','A selected agent is paused or disabled.');
      }
      const providerIds=[...new Set(tasks.flatMap((task)=>{
        const ids=[task.providerConnectionId||agents.get(task.assignedAgentId)?.provider_connection_id].filter(Boolean);
        if(task.input?.taskType==='agent_team') {
          const team=task.input.agentTeam;
          ids.push(team.planner.providerConnectionId,team.executor.providerConnectionId,
            ...team.critics.map((member)=>member.providerConnectionId),
            team.synthesizer.providerConnectionId,team.arbiter.providerConnectionId);
        }
        return ids;
      }))];
      if(providerIds.length) {
        const providers=await db.query("SELECT id FROM provider_connections WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND status='connected'",[workspaceId,providerIds]);
        if(providers.rowCount!==providerIds.length) throw apiError(409,'PROVIDER_NOT_READY','Every assigned provider must be connected and validated.');
      }
      const runId=randomUUID();
      const runInsert=await db.query(
        'INSERT INTO runs (id,workspace_id,project_id,created_by,objective,status,idempotency_key,input,chat_session_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,workspace_id,project_id,chat_session_id,objective,status,result,created_at,updated_at,started_at,completed_at',
        [runId,workspaceId,projectId,req.auth.userId,objective.trim(),'queued',idem,{taskCount:tasks.length,source:'api',concurrency},chatSessionId]
      );
      await db.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3) ON CONFLICT (workspace_id,run_id) DO NOTHING',[workspaceId,runId,req.auth.userId]);
      const taskIds=new Map();
      for(const task of tasks) {
        const taskId=randomUUID();taskIds.set(task.key,taskId);
        const agent=task.assignedAgentId?agents.get(task.assignedAgentId):null;
        const providerId=task.providerConnectionId||agent?.provider_connection_id||null;
        await db.query(
          'INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,instructions,status,assigned_agent_id,assigned_provider_connection_id,input,max_attempts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [taskId,workspaceId,runId,task.key,task.title,task.instructions,task.dependsOn.length?'pending':'ready',task.assignedAgentId,providerId,{...task.input,modelId:task.modelId||agent?.model_id||null,position:task.position},2]
        );
      }
      for(const task of tasks) {
        for(const dependency of task.dependsOn) {
          await db.query(
            'INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',
            [workspaceId,runId,taskIds.get(task.key),taskIds.get(dependency)]
          );
        }
      }
      await db.query(
        'INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5)',
        [workspaceId,runId,'run.queued','Run queued with '+tasks.length+' tasks.',{objective:objective.trim(),taskCount:tasks.length}]
      );
      await db.query(
        'INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'run.created','run',runId,{taskCount:tasks.length,projectId}]
      );
      const taskRows=await db.query('SELECT id,task_key,title,status,assigned_agent_id,assigned_provider_connection_id,attempt_count,max_attempts FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at ASC',[workspaceId,runId]);
      return {run:runInsert.rows[0],tasks:taskRows.rows,reused:false};
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(result.reused?200:201).json({run:runSummary(result.run),tasks:result.tasks,reused:result.reused});
  }));

  router.get('/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_RUN_ID','Run ID is invalid.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const run=await db.query('SELECT id,workspace_id,project_id,chat_session_id,objective,status,result,created_at,updated_at,started_at,completed_at FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,req.params.id]);
      if(!run.rowCount) return null;
      const tasks=await db.query(
        "SELECT t.id,t.task_key,t.title,t.instructions,t.status,t.assigned_agent_id,t.assigned_provider_connection_id,t.input,t.result,t.attempt_count,t.max_attempts,COALESCE(json_agg(d.depends_on_task_id) FILTER (WHERE d.depends_on_task_id IS NOT NULL), '[]'::json) AS dependencies FROM run_tasks t LEFT JOIN run_task_dependencies d ON d.workspace_id=t.workspace_id AND d.task_id=t.id WHERE t.workspace_id=$1 AND t.run_id=$2 GROUP BY t.id ORDER BY t.created_at ASC",
        [workspaceId,req.params.id]
      );
      return {run:run.rows[0],tasks:tasks.rows};
    });
    if(!result) return res.status(404).json({error:{code:'RUN_NOT_FOUND',message:'Run not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.json({run:runSummary(result.run),tasks:result.tasks});
  }));


  router.post('/:id/approve',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_RUN_ID','Run ID is invalid.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const run=await db.query('SELECT id,status,created_by FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,req.params.id]);
      if(!run.rowCount) return null;
      if(run.rows[0].created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the run creator or a workspace administrator can approve this roadmap.');
      if(run.rows[0].status!=='waiting_approval') throw apiError(409,'ROADMAP_NOT_AWAITING_APPROVAL','This roadmap is no longer waiting for approval. Refresh the run to see its current state.');
      const roots=await db.query("UPDATE run_tasks t SET status='ready',updated_at=now() WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='pending' AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id) RETURNING id",[workspaceId,req.params.id]);
      await db.query("UPDATE runs SET status='queued',input=input || jsonb_build_object('modelSelectionApproved',true),updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,req.params.id]);
      await db.query("UPDATE run_queue SET available_at=now(),lease_until=NULL,leased_by=NULL WHERE workspace_id=$1 AND run_id=$2",[workspaceId,req.params.id]);
      await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.approved',$3,$4)",[workspaceId,req.params.id,'Roadmap approved. K.E.Y is starting the selected tasks.',{readyTaskCount:roots.rowCount}]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,req.auth.userId,'run.roadmap_approved','run',req.params.id,{readyTaskCount:roots.rowCount}]);
      return {readyTaskCount:roots.rowCount};
    });
    if(!result) return res.status(404).json({error:{code:'RUN_NOT_FOUND',message:'Run not found.'}});
    return res.json({status:'queued',...result});
  }));

  router.patch('/:id/tasks/:taskId/route',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,mode='manual',providerConnectionId,modelId}=req.body||{};validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)||!UUID.test(req.params.taskId)) throw apiError(400,'INVALID_TASK_ROUTE','Run or task ID is invalid.');
    if(!['auto','manual'].includes(mode)) throw apiError(400,'INVALID_ROUTING_MODE','Choose AUTO or a specific connected model.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const run=await db.query('SELECT status,created_by FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,req.params.id]);
      if(!run.rowCount) return null;
      if(run.rows[0].created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the run creator or a workspace administrator can change task routing.');
      if(!['waiting_approval','queued','running'].includes(run.rows[0].status)) throw apiError(409,'RUN_NOT_ACTIVE','Task routing can only be changed before the run is complete.');
      const task=await db.query("SELECT id,status,input FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 AND id=$3 FOR UPDATE",[workspaceId,req.params.id,req.params.taskId]);
      if(!task.rowCount) throw apiError(404,'TASK_NOT_FOUND','Task not found in this run.');
      if(!['pending','ready'].includes(task.rows[0].status)) throw apiError(409,'TASK_ALREADY_STARTED','This task has already started or completed. You can change routing for other tasks that have not started yet.');
      let connectionId=null,selectedModel=null,agentId=null;
      const input={...(task.rows[0].input||{})};
      if(mode==='auto') {
        const recommended=input.recommendedRoute;
        if(recommended?.providerConnectionId&&recommended?.modelId) {
          connectionId=recommended.providerConnectionId;selectedModel=recommended.modelId;agentId=recommended.agentId||null;
        }
        input.routingMode='auto';
        if(recommended?.agentTeam) { input.taskType='agent_team'; input.agentTeam=recommended.agentTeam; }
        delete input.routingOverride;
      } else {
        if(typeof providerConnectionId!=='string'||!UUID.test(providerConnectionId)||typeof modelId!=='string'||! /^[a-zA-Z0-9._:/-]{1,200}$/.test(modelId)) throw apiError(400,'INVALID_MODEL_ROUTE','Select a valid provider connection and model.');
        const match=await db.query("SELECT a.id,a.provider_connection_id,a.model_id FROM agents a JOIN provider_connections p ON p.workspace_id=a.workspace_id AND p.id=a.provider_connection_id WHERE a.workspace_id=$1 AND a.provider_connection_id=$2 AND a.model_id=$3 AND a.status NOT IN ('paused','disabled') AND p.status='connected' ORDER BY (a.project_id IS NULL),a.updated_at DESC LIMIT 1",[workspaceId,providerConnectionId,modelId]);
        if(!match.rowCount) throw apiError(409,'MODEL_NOT_AVAILABLE','That model is not available through an enabled agent and connected provider in this workspace.');
        connectionId=match.rows[0].provider_connection_id;selectedModel=match.rows[0].model_id;agentId=match.rows[0].id;
        input.routingMode='manual';
        if(input.taskType==='agent_team'&&input.agentTeam) {
          input.agentTeam={...input.agentTeam,executor:{...input.agentTeam.executor,providerConnectionId:connectionId,modelId:selectedModel}};
        }
        input.routingOverride={providerConnectionId:connectionId,modelId:selectedModel};
      }
      await db.query('UPDATE run_tasks SET assigned_agent_id=$4,assigned_provider_connection_id=$5,input=$6,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND id=$3',[workspaceId,req.params.id,req.params.taskId,agentId,connectionId,{...input,modelId:selectedModel||input.modelId||null}]);
      await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,req.params.id,req.params.taskId,'task.route_changed',mode==='auto'?'Task routing set to AUTO.':'Task model assignment updated.',{mode,providerConnectionId:connectionId,modelId:selectedModel}]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,req.auth.userId,'run.task_route_changed','run_task',req.params.taskId,{mode,providerConnectionId:connectionId,modelId:selectedModel}]);
      return {taskId:req.params.taskId,mode,providerConnectionId:connectionId,modelId:selectedModel};
    });
    if(!result) return res.status(404).json({error:{code:'RUN_NOT_FOUND',message:'Run not found.'}});
    return res.json(result);
  }));

  router.post('/:id/cancel',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_RUN_ID','Run ID is invalid.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const run=await db.query('SELECT id,status,created_by FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,req.params.id]);
      if(!run.rowCount) return null;
      if(run.rows[0].created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the run creator or a workspace administrator can cancel this run.');
      if(!ACTIVE_RUNS.includes(run.rows[0].status)) throw apiError(409,'RUN_NOT_ACTIVE','Only active runs can be cancelled.');
      await db.query("UPDATE runs SET status='cancelled',completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,req.params.id]);
      await db.query("UPDATE run_tasks SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status IN ('pending','ready','running','waiting_approval','verifying')",[workspaceId,req.params.id]);
      await db.query('INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5)',[workspaceId,req.params.id,'run.cancelled','Run cancelled by user.',{}]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',[workspaceId,req.auth.userId,'run.cancelled','run',req.params.id,{}]);
      return true;
    });
    if(!result) return res.status(404).json({error:{code:'RUN_NOT_FOUND',message:'Run not found.'}});
    return res.json({status:'cancelled'});
  }));

  router.get('/:id/events',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_RUN_ID','Run ID is invalid.');
    const headerCursor=Number(req.get('last-event-id')||0);
    const queryCursor=Number(req.query.after||0);
    let cursor=Number.isSafeInteger(headerCursor)&&headerCursor>=0?headerCursor:0;
    if(Number.isSafeInteger(queryCursor)&&queryCursor>cursor) cursor=queryCursor;
    const exists=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query('SELECT id FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,req.params.id]);
      return result.rowCount===1;
    });
    if(!exists) return res.status(404).json({error:{code:'RUN_NOT_FOUND',message:'Run not found.'}});
    res.status(200);
    res.setHeader('Content-Type','text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control','no-cache, no-transform');
    res.setHeader('Connection','keep-alive');
    res.setHeader('X-Accel-Buffering','no');
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');
    let closed=false,lastHeartbeat=Date.now(),timer=null;
    const close=()=>{closed=true;if(timer)clearTimeout(timer);};
    res.on('close',close);
    const poll=async()=>{
      if(closed) return;
      try {
        const events=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
          const result=await db.query(
            'SELECT id,event_type,message,payload,created_at FROM run_events WHERE workspace_id=$1 AND run_id=$2 AND id>$3 ORDER BY id ASC LIMIT 100',
            [workspaceId,req.params.id,cursor]
          );
          return result.rows;
        });
        for(const event of events) {
          cursor=Number(event.id);
          res.write('id: '+event.id+'\n');
          res.write('event: run_event\n');
          res.write('data: '+JSON.stringify({id:event.id,type:event.event_type,message:event.message,payload:event.payload,createdAt:event.created_at})+'\n\n');
        }
        if(Date.now()-lastHeartbeat>15000) {res.write(': keepalive\n\n');lastHeartbeat=Date.now();}
      } catch {
        if(!closed) res.write('event: stream_error\ndata: {"code":"EVENT_STREAM_UNAVAILABLE"}\n\n');
        close();res.end();return;
      }
      if(!closed) timer=setTimeout(poll,1000);
    };
    poll();
  }));

  return router;
}
