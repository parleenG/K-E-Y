import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}
function clean(value,max,label,{required=false}={}){if(typeof value!=='string')throw apiError(400,'INVALID_'+label.toUpperCase(),label+' must be text.');const result=value.trim();if((required&&!result)||Buffer.byteLength(result,'utf8')>max)throw apiError(400,'INVALID_'+label.toUpperCase(),label+' is empty or too long.');return result;}
function checkOrigin(req,{production,webOrigin}){const origin=req.get('origin');if((production&&!origin)||(origin&&origin!==webOrigin))throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');}
function publicProject(row){return{id:row.id,workspaceId:row.workspace_id,name:row.name,description:row.description,createdAt:row.created_at,updatedAt:row.updated_at};}

export function createProjectRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction}}={}){
 const router=Router();const authenticate=createAuthMiddleware({production,databaseContext});
 router.get('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
  const rows=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const result=await db.query('SELECT id,workspace_id,name,description,created_at,updated_at FROM projects WHERE workspace_id=$1 ORDER BY updated_at DESC,created_at ASC',[workspaceId]);
   return result.rows;
  });
  res.setHeader('Cache-Control','no-store');return res.json({projects:rows.map(publicProject)});
 }));
 router.post('/',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});
  const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  const name=clean(req.body?.name,120,'name',{required:true});
  const description=clean(req.body?.description||'',3000,'description');
  const project=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
   const id=randomUUID();
   const result=await db.query('INSERT INTO projects (id,workspace_id,created_by,name,description) VALUES ($1,$2,$3,$4,$5) RETURNING id,workspace_id,name,description,created_at,updated_at',[id,workspaceId,req.auth.userId,name,description]);
   return result.rows[0];
  });
  return res.status(201).json({project:publicProject(project)});
 }));
 router.patch('/:id',authenticate,asyncRoute(async(req,res)=>{
  if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  checkOrigin(req,{production,webOrigin});
  const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
  if(!UUID.test(req.params.id))throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
  const name=req.body?.name===undefined?undefined:clean(req.body.name,120,'name',{required:true});
  const description=req.body?.description===undefined?undefined:clean(req.body.description,3000,'description');
  if(name===undefined&&description===undefined)throw apiError(400,'EMPTY_UPDATE','At least one project field must be supplied.');
  const project=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
   const existing=await db.query('SELECT id,created_by FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,req.params.id]);
   if(!existing.rowCount)throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
   if(membership.role!=='owner'&&membership.role!=='admin'&&existing.rows[0].created_by!==req.auth.userId)throw apiError(403,'PROJECT_MANAGE_FORBIDDEN','Only the project creator or a workspace administrator can edit this project.');
   const result=await db.query('UPDATE projects SET name=COALESCE($3,name),description=COALESCE($4,description),updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,name,description,created_at,updated_at',[workspaceId,req.params.id,name??null,description??null]);
   return result.rows[0];
  });
  return res.json({project:publicProject(project)});
 }));
 return router;
}
