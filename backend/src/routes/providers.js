import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';
import { getEnvironmentVault } from '../security/provider-vault.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS={
  openai:{name:'OpenAI',baseUrl:'https://api.openai.com/v1'},
  anthropic:{name:'Anthropic',baseUrl:'https://api.anthropic.com/v1'},
  gemini:{name:'Google Gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta'},
  deepseek:{name:'DeepSeek',baseUrl:'https://api.deepseek.com/v1'},
  groq:{name:'Groq',baseUrl:'https://api.groq.com/openai/v1'},
  mistral:{name:'Mistral',baseUrl:'https://api.mistral.ai/v1'},
  openrouter:{name:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1'}
};
function safeConnection(row) {
  return {
    id:row.id,workspaceId:row.workspace_id,provider:row.provider,
    displayName:row.display_name,baseUrl:row.base_url,organizationId:row.organization_id,
    status:row.status,lastValidatedAt:row.last_validated_at,
    createdAt:row.created_at,updatedAt:row.updated_at
  };
}
function asyncRoute(fn) { return (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next); }

export function createProviderRouter({
  production=false,
  webOrigin='http://localhost:5173',
  databaseContext={withUserTransaction,withWorkspaceTransaction},
  vaultProvider=getEnvironmentVault
}={}) {
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});
  function checkOrigin(req) {
    const origin=req.get('origin');
    if((production&&!origin)||(origin&&origin!==webOrigin)) {
      const error=new Error('Request origin is not allowed.');
      error.status=403;error.code='ORIGIN_NOT_ALLOWED';throw error;
    }
  }
  function validateWorkspace(value) {
    if(typeof value!=='string'||!UUID.test(value)) {
      const error=new Error('A valid workspaceId is required.');
      error.status=400;error.code='INVALID_WORKSPACE';throw error;
    }
  }
  async function audit(db,userId,workspaceId,action,resourceId,metadata={}) {
    await db.query(
      'INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
      [workspaceId,userId,action,'provider_connection',resourceId,metadata]
    );
  }
  async function findConnection(db,workspaceId,id) {
    const result=await db.query(
      'SELECT id,workspace_id,owner_user_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at FROM provider_connections WHERE workspace_id=$1 AND id=$2 LIMIT 1',
      [workspaceId,id]
    );
    return result.rows[0]||null;
  }
  function canManage(row,userId,role) {
    return role==='owner'||role==='admin'||row.owner_user_id===userId;
  }

  router.get('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const rows=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        'SELECT id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at FROM provider_connections WHERE workspace_id=$1 ORDER BY created_at ASC',
        [workspaceId]
      );
      return result.rows;
    });
    res.setHeader('Cache-Control','no-store');
    return res.json({connections:rows.map(safeConnection)});
  }));

  router.post('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,provider,displayName,apiKey,organizationId}=req.body||{};
    validateWorkspace(workspaceId);
    const template=PROVIDERS[provider];
    if(!template) return res.status(400).json({error:{code:'UNSUPPORTED_PROVIDER',message:'This provider is not supported by the secure vault yet.'}});
    const label=typeof displayName==='string'&&displayName.trim()?displayName.trim().slice(0,80):template.name;
    if(typeof apiKey!=='string'||!apiKey.trim()||Buffer.byteLength(apiKey.trim(),'utf8')>8192) {
      return res.status(400).json({error:{code:'INVALID_CREDENTIAL',message:'A valid provider API key is required.'}});
    }
    if(organizationId!=null&&(typeof organizationId!=='string'||organizationId.length>200)) {
      return res.status(400).json({error:{code:'INVALID_ORGANIZATION',message:'Organization ID is invalid.'}});
    }
    const encrypted=vaultProvider().encrypt(apiKey.trim());
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        'INSERT INTO provider_connections (id,workspace_id,owner_user_id,provider,display_name,base_url,organization_id,secret_ciphertext,secret_nonce,wrapped_data_key,encryption_key_version,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at',
        [randomUUID(),workspaceId,req.auth.userId,provider,label,template.baseUrl,organizationId||null,encrypted.secretCiphertext,encrypted.secretNonce,encrypted.wrappedDataKey,encrypted.encryptionKeyVersion,'needs_reconnect']
      );
      const connection=result.rows[0];
      await audit(db,req.auth.userId,workspaceId,'provider.credential_created',connection.id,{provider});
      return connection;
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({connection:safeConnection(row)});
  }));

  router.post('/:id/reconnect',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,apiKey}=req.body||{};validateWorkspace(workspaceId);
    if(typeof apiKey!=='string'||!apiKey.trim()||Buffer.byteLength(apiKey.trim(),'utf8')>8192) {
      return res.status(400).json({error:{code:'INVALID_CREDENTIAL',message:'A valid provider API key is required.'}});
    }
    const encrypted=vaultProvider().encrypt(apiKey.trim());
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const existing=await findConnection(db,workspaceId,req.params.id);
      if(!existing) return null;
      if(!canManage(existing,req.auth.userId,membership.role)) {
        const error=new Error('You do not have permission to manage this provider connection.');error.status=403;error.code='FORBIDDEN';throw error;
      }
      const result=await db.query(
        'UPDATE provider_connections SET secret_ciphertext=$1,secret_nonce=$2,wrapped_data_key=$3,encryption_key_version=$4,status=$5,last_validated_at=NULL,updated_at=now() WHERE workspace_id=$6 AND id=$7 RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at',
        [encrypted.secretCiphertext,encrypted.secretNonce,encrypted.wrappedDataKey,encrypted.encryptionKeyVersion,'needs_reconnect',workspaceId,req.params.id]
      );
      await audit(db,req.auth.userId,workspaceId,'provider.credential_replaced',req.params.id,{provider:existing.provider});
      return result.rows[0];
    });
    if(!row) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.json({connection:safeConnection(row)});
  }));

  router.post('/:id/disable',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const existing=await findConnection(db,workspaceId,req.params.id);
      if(!existing) return null;
      if(!canManage(existing,req.auth.userId,membership.role)) {
        const error=new Error('You do not have permission to manage this provider connection.');error.status=403;error.code='FORBIDDEN';throw error;
      }
      const result=await db.query(
        "UPDATE provider_connections SET status='disabled',updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at",
        [workspaceId,req.params.id]
      );
      await audit(db,req.auth.userId,workspaceId,'provider.disabled',req.params.id,{provider:existing.provider});
      return result.rows[0];
    });
    if(!row) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    return res.json({connection:safeConnection(row)});
  }));

  router.post('/:id/enable',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const existing=await findConnection(db,workspaceId,req.params.id);
      if(!existing) return null;
      if(!canManage(existing,req.auth.userId,membership.role)) {
        const error=new Error('You do not have permission to manage this provider connection.');error.status=403;error.code='FORBIDDEN';throw error;
      }
      const result=await db.query(
        "UPDATE provider_connections SET status='needs_reconnect',last_validated_at=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at",
        [workspaceId,req.params.id]
      );
      await audit(db,req.auth.userId,workspaceId,'provider.enabled',req.params.id,{provider:existing.provider});
      return result.rows[0];
    });
    if(!row) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    return res.json({connection:safeConnection(row)});
  }));

  router.delete('/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const deleted=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const existing=await findConnection(db,workspaceId,req.params.id);
      if(!existing) return false;
      if(!canManage(existing,req.auth.userId,membership.role)) {
        const error=new Error('You do not have permission to manage this provider connection.');error.status=403;error.code='FORBIDDEN';throw error;
      }
      await audit(db,req.auth.userId,workspaceId,'provider.deleted',req.params.id,{provider:existing.provider});
      await db.query('DELETE FROM provider_connections WHERE workspace_id=$1 AND id=$2',[workspaceId,req.params.id]);
      return true;
    });
    if(!deleted) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.status(204).end();
  }));

  return router;
}
