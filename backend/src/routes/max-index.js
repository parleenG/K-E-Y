import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';
import { hasMaxProAccess, readMaxSubscription } from '../max/subscription.js';
import { indexWorkspaceMetadata } from '../max/indexer.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}

export function createMaxIndexRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction,withWorkspaceTransaction}}={}){
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});
  function checkOrigin(req){const origin=req.get('origin');if((production&&!origin)||(origin&&!(Array.isArray(webOrigin)?webOrigin.includes(origin):origin===webOrigin)))throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');}
  async function requireMaxPro(userId){
    const record=await readMaxSubscription(databaseContext,userId);
    if(!hasMaxProAccess(record))throw apiError(403,'MAX_PRO_REQUIRED','This MAX feature is available with MAX Pro. Upgrade inside MAX to unlock it.');
  }

  router.get('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    await requireMaxPro(req.auth.userId);
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query('SELECT snapshot,content_hash,indexed_items,source_watermarks,last_indexed_at FROM public.max_workspace_indexes WHERE workspace_id=$1 AND indexed_by=$2',[workspaceId,req.auth.userId]);
      return result.rows[0]||null;
    });
    res.setHeader('Cache-Control','no-store');
    return res.json({index:row?{workspaceId,snapshot:row.snapshot,contentHash:row.content_hash,indexedItems:row.indexed_items,sourceWatermarks:row.source_watermarks,lastIndexedAt:row.last_indexed_at}:null});
  }));

  router.post('/scan',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    await requireMaxPro(req.auth.userId);
    const workspaceId=req.body?.workspaceId;validateWorkspace(workspaceId);
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>
      indexWorkspaceMetadata(db,{workspaceId,userId:req.auth.userId})
    );
    res.setHeader('Cache-Control','no-store');
    return res.json({index:result});
  }));
  return router;
}
