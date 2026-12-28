import { randomUUID } from 'node:crypto';
import { withWorkspaceTransaction } from '../db/pool.js';
import { isSafeProjectHandoff } from './context-memory.js';
import { detectMemoryConflicts, rankMemoryCandidates } from './memory-intelligence.js';
import { parseObjectivePlan } from './objective-planner.js';
import { buildAgentTelemetry,rankSpecialistAgents,selectAgentTeamRoles,selectDiverseAgentsByRole } from './agent-router.js';

const RETRYABLE = new Set(['PROVIDER_UPSTREAM_ERROR','PROVIDER_TIMEOUT','PROVIDER_RATE_LIMITED','ETIMEDOUT','ECONNRESET']);
const REPAIRABLE_PLAN_ERRORS=new Set(['PLAN_EMPTY','PLAN_INVALID_JSON','PLAN_INVALID_SHAPE','PLAN_INVALID_TASK','PLAN_INVALID_KEY','PLAN_INVALID_DEPENDENCY','PLAN_INVALID_CAPABILITY','PLAN_DEPENDENCY_CYCLE','PLAN_MISSING_SYNTHESIS','PLAN_INVALID_SYNTHESIS']);
const MAX_AUTOMATIC_TEAMS_PER_RUN=3;
const MAX_ACTIVE_TASKS_PER_WORKSPACE=(()=>{
  const value=Number(process.env.KEY_MAX_ACTIVE_TASKS_PER_WORKSPACE||100);
  return Number.isInteger(value)&&value>=1&&value<=10000?value:100;
})();
export function retryDelayMs(attempt) { return Math.min(30000,500*(2**(Math.max(1,Math.min(Number(attempt)||1,8))-1))); }
const MEMORY_SEARCH_STOP_WORDS=new Set(['about','after','also','and','are','because','been','before','being','but','can','could','does','for','from','have','into','its','may','more','most','not','only','other','our','same','should','some','such','than','that','the','their','them','then','there','these','they','this','those','through','use','using','was','were','what','when','where','which','while','with','would']);
function memorySearchQuery(value) {
  return [...new Set((String(value||'').toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu)||[])
    .filter(word=>!MEMORY_SEARCH_STOP_WORDS.has(word)))].slice(0,16).join(' | ');
}
function failure(error) {
  const code=typeof error?.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(error.code)?error.code:'TASK_EXECUTION_FAILED';
  const message=code==='CREDENTIAL_SESSION_EXPIRED'
    ? 'The provider credential session expired. Reconnect that provider, then retry this task.'
    : 'Task execution failed. Check provider availability and task input.';
  return {code,message};
}
export function createTaskWorker({
  databaseContext={withWorkspaceTransaction},
  executeTask,
  verifyRun,
  findCandidates,
  releaseCandidate=async()=>{},
  workerId=randomUUID(),
  pollIntervalMs=1000,
  concurrency=2,
  leaseDurationMs=90000,
  heartbeatIntervalMs=30000,
  cancellationPollIntervalMs=1000,
  logger={error(){}}
}={}) {
  if(typeof executeTask!=='function') throw new TypeError('executeTask adapter is required.');
  if(typeof findCandidates!=='function') throw new TypeError('findCandidates service query is required.');
  const leaseMs=Math.max(10,Math.min(900000,Number(leaseDurationMs)||90000));
  const heartbeatMs=Math.max(5,Math.min(leaseMs-1,Number(heartbeatIntervalMs)||30000));
  const cancellationPollMs=Math.max(10,Math.min(30000,Number(cancellationPollIntervalMs)||1000));
  let stopped=false;
  const activeControllers=new Set();

  async function claim(candidate) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status,input,project_id FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return null;
      const runConcurrency=Math.max(1,Math.min(8,Number(run.rows[0].input?.concurrency)||2));
      const active=await db.query("SELECT COUNT(*)::int AS count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until>now()",[candidate.workspaceId,candidate.runId]);
      if(active.rows[0].count>=runConcurrency) return null;
      const expired=await db.query("UPDATE run_tasks SET status=CASE WHEN task_key='final_verification' AND attempt_count>=max_attempts THEN 'completed' WHEN attempt_count>=max_attempts THEN 'failed' ELSE 'ready' END,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status='running' AND lease_until<now() RETURNING id,task_key,status,attempt_count,max_attempts",[candidate.workspaceId,candidate.runId]);
      for(const recovered of expired.rows) {
        await db.query("UPDATE provider_usage_events SET outcome='unknown',error_code='WORKER_LEASE_EXPIRED',completed_at=COALESCE(completed_at,now()) WHERE workspace_id=$1 AND task_id=$2 AND attempt_number=$3 AND outcome='started'",[candidate.workspaceId,recovered.id,recovered.attempt_count]);
        if(recovered.status==='completed'&&recovered.task_key==='final_verification') {
          const err={code:'TASK_LEASE_EXPIRED',message:'Independent model review did not finish within its allowed attempts.'};
          await db.query('UPDATE run_tasks SET result=$3 WHERE workspace_id=$1 AND id=$2',[candidate.workspaceId,recovered.id,{verificationError:err,retryable:false}]);
          await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,recovered.id,'task.verification_unavailable','Independent model review exhausted its worker attempts; the deliverable will still be finalized.',{taskKey:recovered.task_key,error:err}]);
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
      const selected=await db.query(`SELECT t.* FROM run_tasks t WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='ready' AND (t.next_attempt_at IS NULL OR t.next_attempt_at<=now())
        AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
        WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')
        ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`,[candidate.workspaceId,candidate.runId]);
      if(!selected.rowCount) {
        const counts=await db.query("SELECT COUNT(*) FILTER (WHERE status IN ('pending','ready','running','waiting_approval','verifying'))::int AS open,COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM run_tasks WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
        if(counts.rows[0].open===0&&counts.rows[0].failed===0&&typeof verifyRun==='function') {
          const tasks=await db.query('SELECT task_key,title,status,attempt_count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',[candidate.workspaceId,candidate.runId]);
          await db.query("UPDATE runs SET status='verifying',result=$3,completed_at=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{tasks:tasks.rows,verified:false,verificationStatus:'pending'}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.verification_started',$3,$4)",[candidate.workspaceId,candidate.runId,'All tasks settled. Final verification is starting.',{taskCount:tasks.rowCount,verified:false}]);
          await db.query("UPDATE run_queue SET available_at=now(),lease_until=NULL,leased_by=NULL WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
        }
        return null;
      }
      const task=selected.rows[0];
      const dependencies=await db.query(
        `SELECT p.task_key,p.title,
                LEFT(COALESCE(p.result->>'handoff',p.result->>'text',p.result->>'output',''),
                  CASE WHEN (SELECT task_key FROM run_tasks WHERE workspace_id=$1 AND id=$3)='final_verification' THEN 6000 ELSE 20000 END) AS output,
                (LENGTH(COALESCE(p.result->>'handoff',p.result->>'text',p.result->>'output',''))>
                  CASE WHEN (SELECT task_key FROM run_tasks WHERE workspace_id=$1 AND id=$3)='final_verification' THEN 6000 ELSE 20000 END) AS output_truncated
         FROM run_task_dependencies d
         JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
         WHERE d.workspace_id=$1 AND d.run_id=$2 AND d.task_id=$3
         ORDER BY p.created_at,p.id`,
        [candidate.workspaceId,candidate.runId,task.id]
      );
      const memoryQuery=memorySearchQuery(task.title+' '+task.instructions);
      const memoryRows=memoryQuery?await db.query(
        `SELECT id,scope,source_type,content,metadata,created_at
         FROM memory_items
         WHERE workspace_id=$1
           AND (
             (scope='project' AND $2::uuid IS NOT NULL AND project_id=$2)
             OR (scope='task' AND source_type='run_episode' AND owner_user_id=$3)
           )
           AND (retention_expires_at IS NULL OR retention_expires_at>now())
           AND COALESCE(metadata->>'status','active') IN ('active','accepted')
           AND to_tsvector('simple',COALESCE(content,'')||' '||COALESCE(metadata->>'title',''))
             @@ to_tsquery('simple',$4)
         ORDER BY ts_rank_cd(
           to_tsvector('simple',COALESCE(content,'')||' '||COALESCE(metadata->>'title','')),
           to_tsquery('simple',$4)
         ) DESC,updated_at DESC,id
         LIMIT 24`,
        [candidate.workspaceId,run.rows[0].project_id,candidate.userId,memoryQuery]
      ): {rows:[]};
      const rankedMemories=rankMemoryCandidates({
        items:memoryRows.rows,
        query:task.title+' '+task.instructions,
        limit:12
      });
      const projectMemoryResults=rankedMemories.map(memory=>({
        task_key:memory.tier+'_memory_'+memory.id,
        title:memory.title,
        output:memory.content,
        source_type:memory.sourceType,
        memory_tier:memory.tier,
        authority:memory.authority,
        verification_status:memory.verificationStatus,
        source_run_id:memory.sourceRunId,
        source_task_id:memory.sourceTaskId,
        also_found_in:memory.alsoFoundIn,
        fact_key:memory.factKey
      }));
      const memoryConflicts=detectMemoryConflicts(rankedMemories);
      if(memoryConflicts.length) projectMemoryResults.push({
        task_key:'memory_conflict_report',
        title:'Unresolved memory conflicts',
        output:JSON.stringify(memoryConflicts),
        source_type:'memory_conflict_report',
        memory_tier:'project',
        authority:'system_analysis',
        verification_status:'unresolved'
      });
      const agentSkills=task.assigned_agent_id?await db.query(
        "SELECT e.name,e.description,e.manifest_content FROM public.agent_skill_assignments a JOIN public.workspace_extensions e ON e.workspace_id=a.workspace_id AND e.id=a.extension_id WHERE a.workspace_id=$1 AND a.agent_id=$2 AND a.status='active' AND e.status='saved' ORDER BY a.created_at,a.id LIMIT 4",
        [candidate.workspaceId,task.assigned_agent_id]
      ): {rows:[]};
      const leaseToken=randomUUID();
      const updated=await db.query("UPDATE run_tasks SET status='running',attempt_count=attempt_count+1,lease_until=now()+($3::int * interval '1 millisecond'),lease_token=$4,updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status='ready' RETURNING attempt_count,max_attempts,lease_token",[candidate.workspaceId,task.id,leaseMs,leaseToken]);
      if(!updated.rowCount) return null;
      await db.query("UPDATE runs SET status='running',started_at=COALESCE(started_at,now()),updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status IN ('queued','planning','running')",[candidate.workspaceId,candidate.runId]);
      await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.started','Task started: '+task.title,{workerId,attempt:updated.rows[0].attempt_count}]);
      return {...task,dependencyResults:dependencies.rows.map(item=>({...item,memory_tier:'working'})),projectMemoryResults,agentSkills:agentSkills.rows,executionContext:run.rows[0].input?.executionContext||null,attempt_count:updated.rows[0].attempt_count,max_attempts:updated.rows[0].max_attempts,leaseToken:updated.rows[0].lease_token};
    });
  }

  async function renewLease(candidate,task) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const result=await db.query(
        "UPDATE run_tasks SET lease_until=now()+($4::int * interval '1 millisecond'),updated_at=now() WHERE workspace_id=$1 AND id=$2 AND status='running' AND lease_token=$3 AND lease_until>now() RETURNING id",
        [candidate.workspaceId,task.id,task.leaseToken,leaseMs]
      );
      return result.rowCount===1;
    });
  }

  async function saveProjectHandoff(db,candidate,task,result,projectId) {
    const handoff=typeof result?.handoff==='string'?result.handoff.trim():'';
    if(!projectId||!isSafeProjectHandoff(handoff)) return;
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('key:project-memory:'||$1||':'||$2||':'||md5($3),0))",
      [candidate.workspaceId,projectId,handoff]
    );
    const duplicate=await db.query(
      "SELECT id FROM memory_items WHERE workspace_id=$1 AND project_id=$2 AND scope='project' AND source_type='agent_handoff' AND content=$3 AND (retention_expires_at IS NULL OR retention_expires_at>now()) LIMIT 1",
      [candidate.workspaceId,projectId,handoff]
    );
    if(duplicate.rowCount) return;
    const metadata={
      title:String(task.title||'Agent handoff').slice(0,160),
      category:'discovery',
      source:'Agent handoff',
      status:'active',
      authority:'agent_generated',
      verificationStatus:'unverified',
      runId:candidate.runId,
      taskId:task.id,
      taskKey:task.task_key,
      agentId:task.assigned_agent_id||null,
      provider:result.provider||null,
      model:result.model||null
    };
    await db.query(
      "INSERT INTO memory_items (id,workspace_id,project_id,owner_user_id,scope,source_type,content,metadata,retention_expires_at) VALUES ($1,$2,$3,$4,'project','agent_handoff',$5,$6,now()+interval '90 days')",
      [randomUUID(),candidate.workspaceId,projectId,candidate.userId,handoff,metadata]
    );
  }

  async function saveRunEpisode(db,candidate,task,result,projectId) {
    const handoff=typeof result?.handoff==='string'?result.handoff.trim():'';
    if(!isSafeProjectHandoff(handoff)) return;
    const duplicate=await db.query(
      "SELECT id FROM memory_items WHERE workspace_id=$1 AND owner_user_id=$2 AND scope='task' AND source_type='run_episode' AND metadata->>'runId'=$3 AND metadata->>'taskId'=$4 LIMIT 1",
      [candidate.workspaceId,candidate.userId,candidate.runId,task.id]
    );
    if(duplicate.rowCount) return;
    const metadata={
      title:String(task.title||'Run episode').slice(0,160),
      category:'execution',
      status:'active',
      authority:'agent_generated',
      verificationStatus:'unverified',
      runId:candidate.runId,
      taskId:task.id,
      taskKey:task.task_key,
      projectId:projectId||null
    };
    await db.query(
      "INSERT INTO memory_items (id,workspace_id,project_id,owner_user_id,scope,source_type,content,metadata,retention_expires_at) VALUES ($1,$2,$3,$4,'task','run_episode',$5,$6,now()+interval '30 days')",
      [randomUUID(),candidate.workspaceId,projectId||null,candidate.userId,handoff,metadata]
    );
  }

  async function settle(candidate,task,outcome) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status,project_id,input FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||!['queued','running'].includes(run.rows[0].status)) return false;
      const locked=await db.query('SELECT status,attempt_count,max_attempts,lease_token FROM run_tasks WHERE workspace_id=$1 AND id=$2 AND lease_until>now() FOR UPDATE',[candidate.workspaceId,task.id]);
      if(!locked.rowCount||locked.rows[0].status!=='running'||locked.rows[0].lease_token!==task.leaseToken) return false;
      if(outcome.ok) {
        const result=outcome.result&&typeof outcome.result==='object'?outcome.result:{output:String(outcome.result??'')};
        if(JSON.stringify(result).length>200000) throw new Error('Task result exceeds storage limit.');
        let objectivePlan=null;
        if(task.task_key==='__objective_plan__') {
          try {
            objectivePlan=parseObjectivePlan(result);
            const active=await db.query(
              "SELECT COUNT(*)::int AS count FROM run_tasks t JOIN runs r ON r.workspace_id=t.workspace_id AND r.id=t.run_id WHERE t.workspace_id=$1 AND r.status=ANY($2::text[]) AND t.status=ANY($3::text[])",
              [candidate.workspaceId,['queued','planning','running','waiting_approval','verifying'],['pending','ready','running','waiting_approval','verifying']]
            );
            if(Math.max(0,active.rows[0].count-1)+objectivePlan.tasks.length>MAX_ACTIVE_TASKS_PER_WORKSPACE) {
              const quotaError=new Error('The generated plan exceeds the remaining workspace task capacity.');
              quotaError.code='PLAN_TASK_QUOTA_EXCEEDED';
              throw quotaError;
            }
          } catch(error) {
            const errorCode=typeof error?.code==='string'?error.code:'PLAN_INVALID';
            const canRepair=REPAIRABLE_PLAN_ERRORS.has(errorCode)&&locked.rows[0].attempt_count<locked.rows[0].max_attempts;
            const err={code:errorCode,message:'The generated execution plan could not be accepted. K.E.Y will request one corrected plan before failing this run.'};
            if(canRepair) {
              const delay=retryDelayMs(locked.rows[0].attempt_count);
              await db.query("UPDATE run_tasks SET status='ready',result=$3,next_attempt_at=now()+($4::int * interval '1 millisecond'),instructions=LEFT(instructions || E'\\n\\nPlanner correction required: return corrected JSON only. Previous validation error code: ' || $5,12000),lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,{error:err,retryable:true,retryDelayMs:delay},delay,errorCode]);
              await db.query("UPDATE run_queue SET available_at=now()+($3::int * interval '1 millisecond'),lease_until=NULL,leased_by=NULL WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId,delay]);
              await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'run.plan_retry_scheduled','The planner returned an invalid DAG; K.E.Y scheduled one bounded correction attempt.',{errorCode,attempt:locked.rows[0].attempt_count,maxAttempts:locked.rows[0].max_attempts,delayMs:delay}]);
              return true;
            }
            await db.query("UPDATE run_tasks SET status='failed',result=$3,next_attempt_at=NULL,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,{error:err,retryable:false}]);
            await db.query("UPDATE run_tasks SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND id<>$3 AND status IN ('pending','ready','running','waiting_approval','verifying')",[candidate.workspaceId,candidate.runId,task.id]);
            await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{error:err,failedTask:task.task_key}]);
            await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'run.plan_rejected','K.E.Y rejected the generated plan before creating executable tasks.',{error:err}]);
            await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
            return true;
          }
        }
        await db.query("UPDATE run_tasks SET status='completed',result=$3,next_attempt_at=NULL,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,result]);
        if(task.task_key==='__objective_plan__') {
          const plan=objectivePlan;
          const plannerModel=typeof task.input?.modelId==='string'?task.input.modelId:'';
          const plannerProviderConnectionId=task.assigned_provider_connection_id;
          const availableAgents=await db.query(
            "SELECT a.id,a.name,a.role,a.provider_connection_id,a.model_id,a.capability_tags,a.configuration,p.provider,pricing.input_usd_per_million::float8 AS input_usd_per_million,pricing.output_usd_per_million::float8 AS output_usd_per_million FROM agents a LEFT JOIN provider_connections p ON p.workspace_id=a.workspace_id AND p.id=a.provider_connection_id LEFT JOIN LATERAL (SELECT CASE WHEN COUNT(*)=1 THEN MAX(input_usd_per_million) END AS input_usd_per_million,CASE WHEN COUNT(*)=1 THEN MAX(output_usd_per_million) END AS output_usd_per_million FROM provider_model_pricing rate WHERE rate.provider=p.provider AND rate.model_id=a.model_id AND rate.effective_from<=now() AND (rate.effective_to IS NULL OR rate.effective_to>now())) pricing ON true WHERE a.workspace_id=$1 AND (a.project_id IS NULL OR a.project_id=$2) AND a.status NOT IN ('paused','disabled') AND (a.provider_connection_id IS NULL OR p.status='connected') ORDER BY (a.project_id=$2) DESC,a.updated_at DESC,a.id",
            [candidate.workspaceId,run.rows[0].project_id]
          );
          const providerConnectionIds=[...new Set(availableAgents.rows.map(agent=>agent.provider_connection_id).filter(Boolean))];
          const usageEvents=providerConnectionIds.length?await db.query(
            "SELECT provider_connection_id,model_id,outcome,latency_ms,error_code,started_at FROM (SELECT provider_connection_id,model_id,outcome,latency_ms,error_code,started_at,ROW_NUMBER() OVER (PARTITION BY provider_connection_id,model_id ORDER BY started_at DESC) AS sample_rank FROM provider_usage_events WHERE workspace_id=$1 AND provider_connection_id=ANY($2::uuid[]) AND outcome IN ('succeeded','failed') AND started_at>now()-interval '30 days') recent WHERE sample_rank<=12",
            [candidate.workspaceId,providerConnectionIds]
          ):{rows:[]};
          const agentTelemetry=buildAgentTelemetry(usageEvents.rows);
          const taskIds=new Map();
          const planned=[];
          let automaticTeamCount=0;
          for(const item of plan.tasks) {
            const routeRanking=rankSpecialistAgents(availableAgents.rows,{
              requiredCapabilities:item.requiredCapabilities,
              routingStrategy:run.rows[0].input?.routingStrategy||'balanced',
              telemetry:agentTelemetry
            });
            const selectedAgent=routeRanking.selected?.agent||null;
            let agentTeam=null;
            if(item.teamRequired&&automaticTeamCount<MAX_AUTOMATIC_TEAMS_PER_RUN) {
              const coreRoles=selectAgentTeamRoles(availableAgents.rows,{telemetry:agentTelemetry});
              const {planner,executor,synthesizer,arbiter}=coreRoles;
              const critics=selectDiverseAgentsByRole(availableAgents.rows,{
                role:'critic',telemetry:agentTelemetry,limit:3
              });
              if(planner&&executor&&synthesizer&&arbiter&&critics.length) {
                const member=(agent,role)=>({
                  role,providerConnectionId:agent.provider_connection_id,modelId:agent.model_id,
                  instructions:typeof agent.configuration?.systemPrompt==='string'?agent.configuration.systemPrompt.slice(0,4000):''
                });
                agentTeam={
                  planner:member(planner,'planner'),
                  executor:member(executor,'executor'),
                  critics:critics.map((agent,index)=>member(agent,'critic-'+(index+1))),
                  synthesizer:member(synthesizer,'synthesizer'),
                  arbiter:member(arbiter,'arbiter'),
                  maxRounds:1,sharedContext:''
                };
                automaticTeamCount++;
              }
            }
            const hasSpecialistRoute=Boolean(selectedAgent?.provider_connection_id&&selectedAgent?.model_id);
            const providerConnectionId=agentTeam?.planner.providerConnectionId||(hasSpecialistRoute?selectedAgent.provider_connection_id:plannerProviderConnectionId);
            const modelId=agentTeam?.planner.modelId||(hasSpecialistRoute?selectedAgent.model_id:plannerModel);
            const fallbackRoutes=agentTeam?[]:routeRanking.fallbackAgents
              .filter(agent=>agent.provider_connection_id!==providerConnectionId)
              .map(agent=>({providerConnectionId:agent.provider_connection_id,modelId:agent.model_id}))
              .slice(0,3);
            const id=randomUUID();
            taskIds.set(item.key,id);
            planned.push({item,id,agent:agentTeam?null:selectedAgent,providerConnectionId,modelId,agentTeam,fallbackRoutes});
          }
          for(const entry of planned) {
            const {item,id,agent,providerConnectionId,modelId,agentTeam,fallbackRoutes}=entry;
            const input={
              modelId,
              recommendedRoute:{providerConnectionId,modelId,agentId:agent?.id||null,agentTeam:agentTeam||null},
              routingMode:'auto',
              maxSharedContextTokens:item.key==='final_synthesis'?4000:2500,
              agentRole:agent?.role||'worker',
              agentName:typeof agent?.name==='string'?agent.name.slice(0,120):'Specialist',
              agentInstructions:typeof agent?.configuration?.systemPrompt==='string'?agent.configuration.systemPrompt.slice(0,8000):'',
              fallbackRoutes,
              requiredCapabilities:item.requiredCapabilities,
              complexity:item.complexity,
              teamRecommended:item.teamRequired&&!agentTeam,
              teamSelected:Boolean(agentTeam),
              ...(agentTeam?{taskType:'agent_team',agentTeam}:{}),
              autoRouted:true,
              routingSource:agentTeam?'workspace_agent_team_roles':'workspace_agent_capabilities',
              plannerProviderConnectionId,
            };
            await db.query(
              'INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,instructions,status,assigned_agent_id,assigned_provider_connection_id,input,max_attempts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
              [id,candidate.workspaceId,candidate.runId,item.key,item.title,item.instructions,'pending',agent?.id||null,providerConnectionId,input,2]
            );
          }
          for(const entry of planned) {
            for(const dependency of entry.item.dependsOn) {
              await db.query(
                'INSERT INTO run_task_dependencies (workspace_id,run_id,task_id,depends_on_task_id) VALUES ($1,$2,$3,$4)',
                [candidate.workspaceId,candidate.runId,entry.id,taskIds.get(dependency)]
              );
            }
          }
          await db.query("UPDATE runs SET input=input || jsonb_build_object('taskCount',$3,'plannerStatus','completed','modelSelectionApproved',false),status='waiting_approval',updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,planned.length]);
          await db.query(
            'INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5)',
            [candidate.workspaceId,candidate.runId,'run.plan_created','K.E.Y created a '+planned.length+'-task execution roadmap. Review model assignments and approve to begin.',{
              taskCount:planned.length,dependencyCount:planned.reduce((count,entry)=>count+entry.item.dependsOn.length,0),
              parallelReadyCount:planned.filter(entry=>entry.item.dependsOn.length===0).length,
              agentAssignments:planned.filter(entry=>entry.agent).length,
              teamRecommendations:planned.filter(entry=>entry.item.teamRequired).length,
              teamAssignments:planned.filter(entry=>entry.agentTeam).length,
              awaitingModelSelection:true,
              plannerModel
            }]
          );
        }
        await db.query('SAVEPOINT episodic_memory_handoff');
        try {
          await saveRunEpisode(db,candidate,task,result,run.rows[0].project_id);
          await db.query('RELEASE SAVEPOINT episodic_memory_handoff');
        } catch(error) {
          await db.query('ROLLBACK TO SAVEPOINT episodic_memory_handoff');
          await db.query('RELEASE SAVEPOINT episodic_memory_handoff');
          logger.error('KEY worker episodic memory write failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
        }
        if(run.rows[0].project_id) {
          await db.query('SAVEPOINT project_memory_handoff');
          try {
            await saveProjectHandoff(db,candidate,task,result,run.rows[0].project_id);
            await db.query('RELEASE SAVEPOINT project_memory_handoff');
          } catch(error) {
            await db.query('ROLLBACK TO SAVEPOINT project_memory_handoff');
            await db.query('RELEASE SAVEPOINT project_memory_handoff');
            logger.error('KEY worker project memory write failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
          }
        }
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.completed','Task completed: '+task.title,{attempt:locked.rows[0].attempt_count}]);
        await db.query(`UPDATE run_tasks t SET status='ready',updated_at=now() WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='pending'
          AND EXISTS (SELECT 1 FROM runs r WHERE r.workspace_id=t.workspace_id AND r.id=t.run_id AND r.status IN ('queued','running'))
          AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
          WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')`,[candidate.workspaceId,candidate.runId]);
      } else {
        const err=failure(outcome.error),retry=RETRYABLE.has(outcome.error?.code)&&locked.rows[0].attempt_count<locked.rows[0].max_attempts;
        await db.query(`UPDATE run_tasks SET status=$3,result=$4,lease_until=NULL,lease_token=NULL,next_attempt_at=CASE WHEN $5::boolean THEN now()+($6::int * interval '1 millisecond') ELSE NULL END,updated_at=now() WHERE workspace_id=$1 AND id=$2`,[candidate.workspaceId,task.id,retry?'ready':'failed',{error:err,retryable:retry,retryDelayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null},retry,retry?retryDelayMs(locked.rows[0].attempt_count):0]);
        await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,retry?'task.retry_scheduled':'task.failed',retry?'Temporary failure; task will be retried.':'Task failed: '+task.title,{error:err,retryable:retry,delayMs:retry?retryDelayMs(locked.rows[0].attempt_count):null}]);
        if(!retry&&task.task_key==='final_verification') {
          const verificationError={code:err.code,message:'Independent model review could not be completed after its allowed attempts.'};
          await db.query("UPDATE run_tasks SET status='completed',result=$3,next_attempt_at=NULL,lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,task.id,{verificationError,retryable:false}]);
          await db.query('INSERT INTO run_events (workspace_id,run_id,task_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5,$6)',[candidate.workspaceId,candidate.runId,task.id,'task.verification_unavailable','Independent model review is unavailable; the completed deliverable will be preserved.',{error:verificationError}]);
          await db.query(`UPDATE run_tasks t SET status='ready',updated_at=now() WHERE t.workspace_id=$1 AND t.run_id=$2 AND t.status='pending'
          AND EXISTS (SELECT 1 FROM runs r WHERE r.workspace_id=t.workspace_id AND r.id=t.run_id AND r.status IN ('queued','running'))
            AND NOT EXISTS (SELECT 1 FROM run_task_dependencies d JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
            WHERE d.workspace_id=t.workspace_id AND d.task_id=t.id AND p.status<>'completed')`,[candidate.workspaceId,candidate.runId]);
        } else if(!retry) {
          await db.query("UPDATE run_tasks SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=now() WHERE workspace_id=$1 AND run_id=$2 AND status IN ('pending','ready','running','waiting_approval','verifying')",[candidate.workspaceId,candidate.runId]);
          await db.query("UPDATE runs SET status='failed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{error:err,failedTask:task.task_key}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.failed',$3,$4)",[candidate.workspaceId,candidate.runId,'Run failed after a task exhausted retries.',{failedTask:task.task_key,error:err}]);
          await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
          return true;
        }
      }
      const counts=await db.query("SELECT COUNT(*) FILTER (WHERE status IN ('pending','ready','running','waiting_approval','verifying'))::int AS open,COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM run_tasks WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
      if(counts.rows[0].open===0&&counts.rows[0].failed===0) {
        const tasks=await db.query('SELECT task_key,title,status,attempt_count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',[candidate.workspaceId,candidate.runId]);
        if (typeof verifyRun === 'function') {
          await db.query("UPDATE runs SET status='verifying',result=$3,completed_at=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{tasks:tasks.rows,verified:false,verificationStatus:'pending'}]);
          await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.verification_started',$3,$4)",[candidate.workspaceId,candidate.runId,'All tasks completed. Deterministic verification checks have started.',{taskCount:tasks.rowCount,verified:false}]);
          await db.query("UPDATE run_queue SET available_at=now(),lease_until=NULL,leased_by=NULL WHERE workspace_id=$1 AND run_id=$2",[candidate.workspaceId,candidate.runId]);
          return true;
        }
        await db.query("UPDATE runs SET status='completed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,{tasks:tasks.rows,verified:false,verificationStatus:'not_run'}]);
        await db.query("INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,'run.completed',$3,$4)",[candidate.workspaceId,candidate.runId,'All tasks completed. Verification has not run.',{taskCount:tasks.rowCount,verified:false}]);
        await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
        return true;
      }
      await db.query(
        `UPDATE run_queue q SET available_at=CASE
          WHEN EXISTS (SELECT 1 FROM runs r WHERE r.workspace_id=q.workspace_id AND r.id=q.run_id AND r.status='waiting_approval') THEN now()+interval '365 days'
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

  async function finalizeVerification(candidate, verification) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const run=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[candidate.workspaceId,candidate.runId]);
      if(!run.rowCount||run.rows[0].status!=='verifying') return false;
      const tasks=await db.query('SELECT task_key,title,status,attempt_count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',[candidate.workspaceId,candidate.runId]);
      const safeVerification=verification&&typeof verification==='object'&&!Array.isArray(verification)?verification:{
        verified:false,verificationStatus:'unavailable',verificationType:'deterministic_structure',
        semanticVerification:'not_performed',checks:[],findings:[{id:'verifier_unavailable',message:'Verification could not be completed.'}]
      };
      const verified=safeVerification.verified===true&&safeVerification.verificationStatus==='verified';
      const verificationStatus=typeof safeVerification.verificationStatus==='string'?safeVerification.verificationStatus:'unavailable';
      const result={tasks:tasks.rows,verified,verificationStatus,verification:safeVerification};
      if(JSON.stringify(result).length>250000) throw new Error('Verification result exceeds storage limit.');
      await db.query("UPDATE runs SET status='completed',result=$3,completed_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2",[candidate.workspaceId,candidate.runId,result]);
      const message=verified
        ? 'Deterministic structural checks and independent model review passed.'
        : verificationStatus==='structural_checks_passed'
          ? 'Deterministic structural checks passed. Semantic correctness has not been independently reviewed.'
          : verificationStatus==='issues_found'
            ? 'Verification checks found incomplete evidence. The run is not verified.'
            : verificationStatus.startsWith('model_review_')
              ? 'Independent model review did not pass or was inconclusive. The deliverable is preserved but not marked verified.'
              : 'Verification was unavailable. The run is not verified.';
      await db.query('INSERT INTO run_events (workspace_id,run_id,event_type,message,payload) VALUES ($1,$2,$3,$4,$5)',[candidate.workspaceId,candidate.runId,'run.verification_completed',message,{verified,verificationStatus,checkCount:Array.isArray(safeVerification.checks)?safeVerification.checks.length:0}]);
      await db.query('DELETE FROM run_queue WHERE workspace_id=$1 AND run_id=$2',[candidate.workspaceId,candidate.runId]);
      return true;
    });
  }

  async function runIsActive(candidate) {
    return databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const result=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2',[candidate.workspaceId,candidate.runId]);
      return result.rowCount===1&&['queued','running'].includes(result.rows[0].status);
    });
  }

  async function processCandidate(candidate) {
    const currentRun=await databaseContext.withWorkspaceTransaction(candidate.userId,candidate.workspaceId,async db=>{
      const result=await db.query('SELECT status FROM runs WHERE workspace_id=$1 AND id=$2',[candidate.workspaceId,candidate.runId]);
      return result.rows[0]?.status||null;
    });
    if(currentRun==='verifying') {
      if(typeof verifyRun!=='function') { await releaseCandidate(candidate); return false; }
      let verification;
      try {
        verification=await verifyRun({userId:candidate.userId,workspaceId:candidate.workspaceId,runId:candidate.runId});
      } catch(error) {
        logger.error('KEY run verification failed',{runId:candidate.runId,code:failure(error).code});
        verification={verified:false,verificationStatus:'unavailable',verificationType:'deterministic_structure',semanticVerification:'not_performed',checks:[],findings:[{id:'verifier_unavailable',message:'Verification could not be completed.'}]};
      }
      return finalizeVerification(candidate,verification);
    }
    const task=await claim(candidate);
    await releaseCandidate(candidate);
    if(!task) return false;
    let outcome;
    const controller=new AbortController();
    let cancellationCheckInFlight=null;
    const checkCancellation=async()=>{
      if(controller.signal.aborted||cancellationCheckInFlight) return cancellationCheckInFlight;
      cancellationCheckInFlight=(async()=>{
        try {
          if(!await runIsActive(candidate)) controller.abort();
        } catch(error) {
          logger.error('KEY worker cancellation check failed',{runId:candidate.runId,code:failure(error).code});
        }
      })().finally(()=>{cancellationCheckInFlight=null;});
      return cancellationCheckInFlight;
    };
    await checkCancellation();
    if(stopped) controller.abort();
    if(controller.signal.aborted) return true;
    activeControllers.add(controller);
    const cancellationTimer=setInterval(()=>{void checkCancellation();},cancellationPollMs);
    cancellationTimer.unref?.();
    let heartbeatInFlight=null;
    const heartbeat=async()=>{
      if(heartbeatInFlight) return heartbeatInFlight;
      heartbeatInFlight=(async()=>{
        try {
          const owned=await renewLease(candidate,task);
          if(!owned) {
            logger.error('KEY worker task lease lost; aborting execution',{runId:candidate.runId,taskId:task.id});
            controller.abort();
          }
        } catch(error) {
          logger.error('KEY worker lease renewal failed; aborting execution',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
          // Without a confirmed lease, continuing risks duplicate side effects after another worker reclaims the task.
          controller.abort();
        }
      })().finally(()=>{heartbeatInFlight=null;});
      return heartbeatInFlight;
    };
    const timer=setInterval(()=>{void heartbeat();},heartbeatMs);
    timer.unref?.();
    try {
      const result=await executeTask({userId:candidate.userId,workspaceId:candidate.workspaceId,runId:candidate.runId,signal:controller.signal,task:{id:task.id,key:task.task_key,title:task.title,instructions:task.instructions,input:task.input,dependencyResults:task.dependencyResults,projectMemoryResults:task.projectMemoryResults,skills:task.agentSkills,agentId:task.assigned_agent_id,providerConnectionId:task.assigned_provider_connection_id,attempt:task.attempt_count,maxAttempts:task.max_attempts,leaseToken:task.leaseToken,executionContext:task.executionContext}});
      outcome={ok:true,result};
    } catch(error) {
      logger.error('KEY worker task failed',{runId:candidate.runId,taskId:task.id,code:failure(error).code});
      outcome={ok:false,error};
    } finally {
      clearInterval(timer);
      clearInterval(cancellationTimer);
      activeControllers.delete(controller);
      if(heartbeatInFlight) await heartbeatInFlight;
      if(cancellationCheckInFlight) await cancellationCheckInFlight;
    }
    if(controller.signal.aborted) return true;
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
  return {
    runOnce,
    start,
    stop(){
      stopped=true;
      for(const controller of activeControllers) controller.abort();
    },
    processCandidate
  };
}
