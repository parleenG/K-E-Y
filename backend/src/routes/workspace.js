import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AGENT_STATUSES=new Set(['idle','paused','disabled']);
const CONFIG_KEYS=new Set(['description','systemPrompt','runtimeType','preferredProviderId','preferredModelId']);
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}
function validateResourceId(value,label){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_RESOURCE_ID',label+' ID is invalid.');}
function projectSummary(row){return{id:row.id,workspaceId:row.workspace_id,name:row.name,description:row.description,createdAt:row.created_at,updatedAt:row.updated_at};}
function safeConfiguration(value,existing={}){
  if(value===undefined)return existing;
  if(!value||typeof value!=='object'||Array.isArray(value))throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent configuration must be an object.');
  const next={...existing};
  for(const key of Object.keys(value)){
    if(!CONFIG_KEYS.has(key))throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent configuration contains an unsupported field.');
    const item=value[key];
    if(key==='systemPrompt'){
      if(typeof item!=='string'||item.length>12000)throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent instructions must be text up to 12,000 characters.');
      next[key]=item;
    }else if(key==='description'){
      if(typeof item!=='string'||item.length>500)throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent description must be text up to 500 characters.');
      next[key]=item;
    }else if(key==='runtimeType'){
      if(!['native','tool','mcp'].includes(item))throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent runtime type is invalid.');
      next[key]=item;
    }else{
      if(typeof item!=='string'||item.length>200)throw apiError(400,'INVALID_AGENT_CONFIGURATION','Agent model binding is invalid.');
      next[key]=item;
    }
  }
  if(Buffer.byteLength(JSON.stringify(next),'utf8')>16000)throw apiError(400,'AGENT_CONFIGURATION_TOO_LARGE','Agent configuration is too large.');
  return next;
}
function normalizeCapabilities(value){
  if(value===undefined)return[];
  if(!Array.isArray(value)||value.length>40)throw apiError(400,'INVALID_CAPABILITIES','Capabilities must be an array of at most 40 items.');
  const result=[...new Set(value.map((item)=>typeof item==='string'?item.trim().toLowerCase():''))];
  if(result.some((item)=>!item||item.length>64||!/^[a-z0-9][a-z0-9 _.-]*$/.test(item)))throw apiError(400,'INVALID_CAPABILITIES','Each capability must be a short text label.');
  return result;
}
function agentSummary(row){
  return{id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,providerConnectionId:row.provider_connection_id,
    name:row.name,role:row.role,modelId:row.model_id,capabilities:row.capability_tags||[],
    configuration:row.configuration||{},status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};
}
function validateAgentInput(body,{partial=false,current=null}={}){
  const name=body.name===undefined?current?.name:(typeof body.name==='string'?body.name.trim():'');
  const role=body.role===undefined?current?.role:(typeof body.role==='string'?body.role.trim():'');
  if(!name||name.length>120)throw apiError(400,'INVALID_AGENT_NAME','Agent name is required and must be at most 120 characters.');
  if(!role||role.length>64||!/^[a-zA-Z0-9 _.-]+$/.test(role))throw apiError(400,'INVALID_AGENT_ROLE','Agent role must be a short label.');
  const modelId=body.modelId===undefined?current?.model_id:(typeof body.modelId==='string'?body.modelId.trim():null);
  if(modelId!==null&&modelId!==undefined&&modelId.length>200)throw apiError(400,'INVALID_MODEL','Model ID is too long.');
  const projectId=body.projectId===undefined?current?.project_id??null:body.projectId;
  if(projectId!==null&&!UUID.test(projectId))throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
  const providerConnectionId=body.providerConnectionId===undefined?current?.provider_connection_id??null:body.providerConnectionId;
  if(providerConnectionId!==null&&!UUID.test(providerConnectionId))throw apiError(400,'INVALID_PROVIDER','Provider connection ID is invalid.');
  const status=body.status===undefined?current?.status??'idle':body.status;
  if(!AGENT_STATUSES.has(status)&&!(status==='busy'&&body.status===undefined))throw apiError(400,'INVALID_AGENT_STATUS','Agent status must be idle, paused or disabled.');
  const capabilities=body.capabilities===undefined?(current?.capability_tags||[]):normalizeCapabilities(body.capabilities);
  const configuration=safeConfiguration(body.configuration,current?.configuration||{});
  return{name,role,modelId:modelId||null,projectId,providerConnectionId,status,capabilities,configuration};
}

export function createWorkspaceRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction}}={}){
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});
  function checkOrigin(req){const origin=req.get('origin');if((production&&!origin)||(origin&&!(Array.isArray(webOrigin)?webOrigin.includes(origin):origin===webOrigin)))throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');}
  router.get('/projects',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const projects=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query('SELECT id,workspace_id,name,description,created_at,updated_at FROM projects WHERE workspace_id=$1 ORDER BY updated_at DESC,id',[workspaceId]);
      return result.rows.map(projectSummary);
    });
    res.setHeader('Cache-Control','no-store');return res.json({projects});
  }));
  router.post('/projects',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    const name=typeof req.body?.name==='string'?req.body.name.trim():'';
    const description=typeof req.body?.description==='string'?req.body.description.trim():'';
    if(!name||name.length>120||description.length>2000)throw apiError(400,'INVALID_PROJECT','Project name is required (max 120 characters) and description must be at most 2,000 characters.');
    const project=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const inserted=await db.query('INSERT INTO projects (id,workspace_id,created_by,name,description) VALUES ($1,$2,$3,$4,$5) RETURNING id,workspace_id,name,description,created_at,updated_at',
        [randomUUID(),workspaceId,req.auth.userId,name,description]);
      const row=inserted.rows[0];
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'project.created','project',row.id,{}]);
      return projectSummary(row);
    });
    res.setHeader('Cache-Control','no-store');return res.status(201).json({project});
  }));
  router.patch('/projects/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const workspaceId=req.body?.workspaceId||req.query.workspaceId;validateWorkspace(workspaceId);validateResourceId(req.params.id,'Project');
    const name=req.body?.name===undefined?undefined:(typeof req.body.name==='string'?req.body.name.trim():'');
    const description=req.body?.description===undefined?undefined:(typeof req.body.description==='string'?req.body.description.trim():'');
    if(name!==undefined&&(!name||name.length>120))throw apiError(400,'INVALID_PROJECT_NAME','Project name is required and must be at most 120 characters.');
    if(description!==undefined&&description.length>2000)throw apiError(400,'INVALID_PROJECT_DESCRIPTION','Project description must be at most 2,000 characters.');
    if(name===undefined&&description===undefined)throw apiError(400,'EMPTY_UPDATE','Provide a project name or description to update.');
    const project=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const updated=await db.query('UPDATE projects SET name=COALESCE($3,name),description=COALESCE($4,description),updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,name,description,created_at,updated_at',
        [workspaceId,req.params.id,name??null,description??null]);
      if(!updated.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found.');
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'project.updated','project',req.params.id,{fields:[...(name!==undefined?['name']:[]),...(description!==undefined?['description']:[])]}]);
      return projectSummary(updated.rows[0]);
    });
    res.setHeader('Cache-Control','no-store');return res.json({project});
  }));
  router.get('/agents',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const agents=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query('SELECT id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at FROM agents WHERE workspace_id=$1 ORDER BY updated_at DESC,id',[workspaceId]);
      return result.rows.map(agentSummary);
    });
    res.setHeader('Cache-Control','no-store');return res.json({agents});
  }));
  router.post('/agents',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    const agent=validateAgentInput(req.body||{});
    const created=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      if(agent.projectId){const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,agent.projectId]);if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');}
      if(agent.providerConnectionId){const provider=await db.query("SELECT id FROM provider_connections WHERE workspace_id=$1 AND id=$2 AND status='connected'",[workspaceId,agent.providerConnectionId]);if(!provider.rowCount)throw apiError(409,'PROVIDER_NOT_READY','The selected provider connection is not available.');}
      const id=randomUUID();
      const inserted=await db.query('INSERT INTO agents (id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at',
        [id,workspaceId,agent.projectId,agent.providerConnectionId,agent.name,agent.role,agent.modelId,agent.capabilities,agent.configuration,agent.status]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'agent.created','agent',id,{role:agent.role}]);
      return agentSummary(inserted.rows[0]);
    });
    res.setHeader('Cache-Control','no-store');return res.status(201).json({agent:created});
  }));
  router.patch('/agents/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const workspaceId=req.body?.workspaceId||req.query.workspaceId;validateWorkspace(workspaceId);validateResourceId(req.params.id,'Agent');
    const updated=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const currentResult=await db.query('SELECT id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at FROM agents WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,req.params.id]);
      if(!currentResult.rowCount)throw apiError(404,'AGENT_NOT_FOUND','Agent not found.');
      const current=currentResult.rows[0];const agent=validateAgentInput(req.body||{},{partial:true,current});
      if(agent.projectId){const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,agent.projectId]);if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');}
      if(agent.providerConnectionId){const provider=await db.query("SELECT id FROM provider_connections WHERE workspace_id=$1 AND id=$2 AND status='connected'",[workspaceId,agent.providerConnectionId]);if(!provider.rowCount)throw apiError(409,'PROVIDER_NOT_READY','The selected provider connection is not available.');}
      const result=await db.query('UPDATE agents SET project_id=$3,provider_connection_id=$4,name=$5,role=$6,model_id=$7,capability_tags=$8,configuration=$9,status=$10,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at',
        [workspaceId,req.params.id,agent.projectId,agent.providerConnectionId,agent.name,agent.role,agent.modelId,agent.capabilities,agent.configuration,agent.status]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'agent.updated','agent',req.params.id,{status:agent.status}]);
      return agentSummary(result.rows[0]);
    });
    res.setHeader('Cache-Control','no-store');return res.json({agent:updated});
  }));

  router.get('/memory',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId,projectId=req.query.projectId;validateWorkspace(workspaceId);validateResourceId(projectId,'Project');
    const memories=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);
      if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
      const result=await db.query("SELECT id,workspace_id,project_id,owner_user_id,source_type,content,metadata,created_at,updated_at FROM memory_items WHERE workspace_id=$1 AND project_id=$2 AND scope='project' AND (retention_expires_at IS NULL OR retention_expires_at>now()) ORDER BY updated_at DESC,id LIMIT 250",[workspaceId,projectId]);
      return result.rows.map((row)=>({
        id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,category:row.metadata?.category||'discovery',
        title:row.metadata?.title||'Project memory',summary:row.content,source:row.metadata?.source||row.source_type,
        authority:row.metadata?.authority||'user_curated',verificationStatus:row.metadata?.verificationStatus||'user_curated',
        sourceRunId:row.metadata?.runId||null,sourceTaskId:row.metadata?.taskId||null,
        createdAt:row.created_at,updatedAt:row.updated_at
      }));
    });
    res.setHeader('Cache-Control','no-store');return res.json({memories});
  }));
  router.post('/memory',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const {workspaceId,projectId}=req.body||{};validateWorkspace(workspaceId);validateResourceId(projectId,'Project');
    const title=typeof req.body?.title==='string'?req.body.title.trim():'';
    const summary=typeof req.body?.summary==='string'?req.body.summary.trim():'';
    const category=req.body?.category||'discovery';
    const source=typeof req.body?.source==='string'?req.body.source.trim().slice(0,120):'Manual Project Decision';
    if(!title||title.length>160||!summary||summary.length>10000||!['decision','discovery'].includes(category))throw apiError(400,'INVALID_MEMORY','Memory title, summary or category is invalid.');
    if(/(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(title+' '+summary+' '+source))throw apiError(400,'SECRET_LIKE_MEMORY','Provider credentials and private keys must not be stored in project memory.');
    const memory=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);
      if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
      const inserted=await db.query("INSERT INTO memory_items (id,workspace_id,project_id,owner_user_id,scope,source_type,content,metadata) VALUES ($1,$2,$3,$4,'project','manual_project_decision',$5,$6) RETURNING id,workspace_id,project_id,source_type,content,metadata,created_at,updated_at",
        [randomUUID(),workspaceId,projectId,req.auth.userId,summary,{title,category,source,authority:'user_curated',verificationStatus:'user_curated'}]);
      const row=inserted.rows[0];
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'memory.created','memory_item',row.id,{projectId,category}]);
      return{id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,category:row.metadata.category,title:row.metadata.title,summary:row.content,source:row.metadata.source,authority:row.metadata.authority||'user_curated',verificationStatus:row.metadata.verificationStatus||'user_curated',sourceRunId:row.metadata.runId||null,sourceTaskId:row.metadata.taskId||null,createdAt:row.created_at,updatedAt:row.updated_at};
    });
    res.setHeader('Cache-Control','no-store');return res.status(201).json({memory});
  }));
  router.patch('/memory/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const workspaceId=req.body?.workspaceId||req.query.workspaceId;const projectId=req.body?.projectId||req.query.projectId;validateWorkspace(workspaceId);validateResourceId(projectId,'Project');validateResourceId(req.params.id,'Memory item');
    const title=typeof req.body?.title==='string'?req.body.title.trim():'';
    const summary=typeof req.body?.summary==='string'?req.body.summary.trim():'';
    const category=req.body?.category||'discovery';
    const source=typeof req.body?.source==='string'?req.body.source.trim().slice(0,120):'Manual Project Decision';
    if(!title||title.length>160||!summary||summary.length>10000||!['decision','discovery'].includes(category))throw apiError(400,'INVALID_MEMORY','Memory title, summary or category is invalid.');
    if(/(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|Bearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(title+' '+summary+' '+source))throw apiError(400,'SECRET_LIKE_MEMORY','Provider credentials and private keys must not be stored in project memory.');
    const memory=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const updated=await db.query("UPDATE memory_items SET content=$4,metadata=COALESCE(metadata,'{}'::jsonb)||$5::jsonb,updated_at=now() WHERE workspace_id=$1 AND project_id=$2 AND id=$3 AND scope='project' RETURNING id,workspace_id,project_id,source_type,content,metadata,created_at,updated_at",
        [workspaceId,projectId,req.params.id,summary,{title,category,source}]);
      if(!updated.rowCount)throw apiError(404,'MEMORY_NOT_FOUND','Project memory item not found.');
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'memory.updated','memory_item',req.params.id,{projectId,category}]);
      const row=updated.rows[0];
      return{id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,category:row.metadata.category,title:row.metadata.title,summary:row.content,source:row.metadata.source,authority:row.metadata.authority||'user_curated',verificationStatus:row.metadata.verificationStatus||'user_curated',sourceRunId:row.metadata.runId||null,sourceTaskId:row.metadata.taskId||null,createdAt:row.created_at,updatedAt:row.updated_at};
    });
    res.setHeader('Cache-Control','no-store');return res.json({memory});
  }));
  router.delete('/memory/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);const workspaceId=req.query.workspaceId,projectId=req.query.projectId;validateWorkspace(workspaceId);validateResourceId(projectId,'Project');validateResourceId(req.params.id,'Memory item');
    const deleted=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query("DELETE FROM memory_items WHERE workspace_id=$1 AND project_id=$2 AND id=$3 AND scope='project' RETURNING id",[workspaceId,projectId,req.params.id]);
      if(!result.rowCount)throw apiError(404,'MEMORY_NOT_FOUND','Project memory item not found.');
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'memory.deleted','memory_item',req.params.id,{projectId}]);
      return true;
    });
    res.setHeader('Cache-Control','no-store');return res.json({deleted});
  }));
  return router;
}
