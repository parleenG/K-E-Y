import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}
function checkOrigin(req,{production,webOrigin}){const origin=req.get('origin');if((production&&!origin)||(origin&&origin!==webOrigin))throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');}
function text(value,max,label,{required=false}={}){if(typeof value!=='string')throw apiError(400,'INVALID_'+label.toUpperCase(),label+' must be text.');const result=value.trim();if((required&&!result)||Buffer.byteLength(result,'utf8')>max)throw apiError(400,'INVALID_'+label.toUpperCase(),label+' is empty or too long.');return result;}
function normalizeCapabilities(value){if(value===undefined)return undefined;if(!Array.isArray(value)||value.length>24)throw apiError(400,'INVALID_CAPABILITIES','Capabilities must be an array of at most 24 items.');const items=[...new Set(value.map((item)=>text(item,64,'capability',{required:true})))];return items;}
function normalizeConfiguration(value,previous={}){if(value===undefined)return previous;if(!value||typeof value!=='object'||Array.isArray(value))throw apiError(400,'INVALID_CONFIGURATION','Agent configuration must be an object.');const next={...previous};for(const key of ['description','systemPrompt','preferredProviderId','preferredModelId'])if(value[key]!==undefined){const max=key==='systemPrompt'?12000:key==='description'?1000:200;next[key]=text(value[key],max,key);}
 if(value.enabled!==undefined){if(typeof value.enabled!=='boolean')throw apiError(400,'INVALID_ENABLED','Agent enabled must be boolean.');next.enabled=value.enabled;}
 return next;
}
function publicAgent(row){const configuration=row.configuration&&typeof row.configuration==='object'?row.configuration:{};return{id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,name:row.name,role:row.role,providerConnectionId:row.provider_connection_id,modelId:row.model_id,capabilities:row.capability_tags||[],description:configuration.description||'',systemPrompt:configuration.systemPrompt||'',preferredProviderId:configuration.preferredProviderId||'auto',preferredModelId:configuration.preferredModelId||row.model_id||'auto',enabled:configuration.enabled!==false&&row.status!=='disabled',status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};}
async function validateProvider(db,workspaceId,id){if(!id)return null;if(!UUID.test(id))throw apiError(400,'INVALID_PROVIDER','Provider connection ID is invalid.');const found=await db.query('SELECT id FROM provider_connections WHERE workspace_id=$1 AND id=$2 AND status=$3',[workspaceId,id,'connected']);if(!found.rowCount)throw apiError(400,'PROVIDER_NOT_CONNECTED','The selected provider connection is not active in this workspace.');return id;}
export function createAgentRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction}}={}){
 const router=Router();const authenticate=createAuthMiddleware({production,databaseContext});
 router.get('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
  const rows=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const result=await db.query('SELECT id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at FROM agents WHERE workspace_id=$1 AND project_id IS NULL ORDER BY created_at ASC',[workspaceId]);return result.rows;
  });
  res.setHeader('Cache-Control','no-store');return res.json({agents:rows.map(publicAgent)});
 }));
 router.post('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  const name=text(req.body?.name,120,'name',{required:true});const role=text(req.body?.role||'worker',64,'role',{required:true});
  const capabilities=normalizeCapabilities(req.body?.capabilities)||[];const configuration=normalizeConfiguration(req.body?.configuration||{});
  const modelId=req.body?.modelId==null?null:text(req.body.modelId,200,'modelId');
  const enabled=configuration.enabled!==false;
  const agent=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const providerConnectionId=await validateProvider(db,workspaceId,req.body?.providerConnectionId||null);
   const id=randomUUID();const result=await db.query('INSERT INTO agents (id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status) VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at',[id,workspaceId,providerConnectionId,name,role,modelId,capabilities,JSON.stringify(configuration),enabled?'idle':'disabled']);return result.rows[0];
  });
  return res.status(201).json({agent:publicAgent(agent)});
 }));
 router.patch('/:id',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  if(!UUID.test(req.params.id))throw apiError(400,'INVALID_AGENT','Agent ID is invalid.');
  const agent=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const existing=await db.query('SELECT id,name,role,provider_connection_id,model_id,capability_tags,configuration,status FROM agents WHERE workspace_id=$1 AND id=$2 AND project_id IS NULL',[workspaceId,req.params.id]);
   if(!existing.rowCount)throw apiError(404,'AGENT_NOT_FOUND','Agent not found in this workspace.');
   const current=existing.rows[0];const body=req.body||{};
   const name=body.name===undefined?current.name:text(body.name,120,'name',{required:true});
   const role=body.role===undefined?current.role:text(body.role,64,'role',{required:true});
   const capabilities=normalizeCapabilities(body.capabilities)??current.capability_tags;
   const configuration=normalizeConfiguration(body.configuration,current.configuration||{});
   const modelId=body.modelId===undefined?current.model_id:(body.modelId===null?null:text(body.modelId,200,'modelId'));
   const providerConnectionId=body.providerConnectionId===undefined||body.providerConnectionId===current.provider_connection_id
    ?current.provider_connection_id:await validateProvider(db,workspaceId,body.providerConnectionId);
   const hasEnabledUpdate=Boolean(body.configuration&&Object.prototype.hasOwnProperty.call(body.configuration,'enabled'));
   const enabled=hasEnabledUpdate?configuration.enabled:current.status!=='disabled';
   const nextStatus=hasEnabledUpdate?(enabled?(current.status==='busy'?'busy':'idle'):'disabled'):current.status;
   const result=await db.query('UPDATE agents SET name=$3,role=$4,provider_connection_id=$5,model_id=$6,capability_tags=$7,configuration=$8::jsonb,status=$9,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at',[workspaceId,req.params.id,name,role,providerConnectionId,modelId,capabilities,JSON.stringify(configuration),nextStatus]);return result.rows[0];
  });
  return res.json({agent:publicAgent(agent)});
 }));
 return router;
}
