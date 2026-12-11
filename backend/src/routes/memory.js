import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CATEGORIES=new Set(['decision','discovery','constraint','requirement','architecture','reference','other']);
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}
function clean(value,max,label,{required=false}={}){if(typeof value!=='string')throw apiError(400,'INVALID_'+label.toUpperCase(),label+' must be text.');const result=value.trim();if((required&&!result)||Buffer.byteLength(result,'utf8')>max)throw apiError(400,'INVALID_'+label.toUpperCase(),label+' is empty or too long.');return result;}
function checkOrigin(req,{production,webOrigin}){const origin=req.get('origin');if((production&&!origin)||(origin&&origin!==webOrigin))throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');}
function publicMemory(row){const metadata=row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata)?row.metadata:{};return{id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,scope:row.scope,category:metadata.category||'other',title:metadata.title||'Untitled context',summary:row.content,source:metadata.source||row.source_type,pinned:metadata.pinned===true,createdAt:row.created_at,updatedAt:row.updated_at};}
function normalizeMetadata(value,previous={}){if(value===undefined)return previous;if(!value||typeof value!=='object'||Array.isArray(value))throw apiError(400,'INVALID_METADATA','Memory metadata must be an object.');const next={...previous};if(value.title!==undefined)next.title=clean(value.title,160,'title',{required:true});if(value.category!==undefined){if(!CATEGORIES.has(value.category))throw apiError(400,'INVALID_CATEGORY','Memory category is not supported.');next.category=value.category;}if(value.source!==undefined)next.source=clean(value.source,160,'source');if(value.pinned!==undefined){if(typeof value.pinned!=='boolean')throw apiError(400,'INVALID_PINNED','Pinned must be boolean.');next.pinned=value.pinned;}return next;}
export function createMemoryRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction}}={}){
 const router=Router();const authenticate=createAuthMiddleware({production,databaseContext});
 router.get('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
  const projectId=req.query.projectId||null;if(projectId&&!UUID.test(projectId))throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
  const rows=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   if(projectId){const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');}
   const result=await db.query('SELECT id,workspace_id,project_id,scope,source_type,content,metadata,created_at,updated_at FROM memory_items WHERE workspace_id=$1 AND ((project_id=$2) OR (project_id IS NULL AND scope=$3)) ORDER BY updated_at DESC LIMIT 200',[workspaceId,projectId,'workspace']);
   return result.rows;
  });
  res.setHeader('Cache-Control','no-store');return res.json({memories:rows.map(publicMemory)});
 }));
 router.post('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  const projectId=req.body?.projectId||null;if(projectId&&!UUID.test(projectId))throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
  const title=clean(req.body?.title,160,'title',{required:true});
  const content=clean(req.body?.summary,12000,'summary',{required:true});
  const category=req.body?.category||'other';if(!CATEGORIES.has(category))throw apiError(400,'INVALID_CATEGORY','Memory category is not supported.');
  const source=clean(req.body?.source||'Manual Project Memory',160,'source');
  const metadata={title,category,source,pinned:req.body?.pinned===true};
  const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   if(projectId){const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);if(!project.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');}
   const result=await db.query('INSERT INTO memory_items (id,workspace_id,project_id,owner_user_id,scope,source_type,content,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING id,workspace_id,project_id,scope,source_type,content,metadata,created_at,updated_at',[randomUUID(),workspaceId,projectId,req.auth.userId,projectId?'project':'workspace','user_entry',content,JSON.stringify(metadata)]);
   return result.rows[0];
  });
  return res.status(201).json({memory:publicMemory(row)});
 }));
 router.patch('/:id',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  if(!UUID.test(req.params.id))throw apiError(400,'INVALID_MEMORY','Memory ID is invalid.');
  const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const existing=await db.query('SELECT id,owner_user_id,scope,source_type,content,metadata,project_id FROM memory_items WHERE workspace_id=$1 AND id=$2',[workspaceId,req.params.id]);
   if(!existing.rowCount)throw apiError(404,'MEMORY_NOT_FOUND','Memory entry not found in this workspace.');
   const current=existing.rows[0];if(current.owner_user_id&&current.owner_user_id!==req.auth.userId)throw apiError(403,'MEMORY_EDIT_FORBIDDEN','Only the entry owner can edit this memory.');
   const content=req.body?.summary===undefined?current.content:clean(req.body.summary,12000,'summary',{required:true});
   const metadata=normalizeMetadata(req.body?.metadata,current.metadata||{});
   const result=await db.query('UPDATE memory_items SET content=$3,metadata=$4::jsonb,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,project_id,scope,source_type,content,metadata,created_at,updated_at',[workspaceId,req.params.id,content,JSON.stringify(metadata)]);
   return result.rows[0];
  });
  return res.json({memory:publicMemory(row)});
 }));
 router.delete('/:id',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);if(!UUID.test(req.params.id))throw apiError(400,'INVALID_MEMORY','Memory ID is invalid.');
  await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const result=await db.query('DELETE FROM memory_items WHERE workspace_id=$1 AND id=$2 AND owner_user_id=$3 RETURNING id',[workspaceId,req.params.id,req.auth.userId]);
   if(!result.rowCount)throw apiError(404,'MEMORY_NOT_FOUND','Memory entry not found or cannot be deleted.');
  });
  return res.status(204).end();
 }));
 return router;
}
