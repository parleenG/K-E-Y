import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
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
  openrouter:{name:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1'},
  xai:{name:'xAI (Grok)',baseUrl:'https://api.x.ai/v1'},
  perplexity:{name:'Perplexity Sonar',baseUrl:'https://api.perplexity.ai'}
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
  vaultProvider=getEnvironmentVault,
  fetchImpl=fetch
}={}) {
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});
  // Define route middleware before registering routes that reference it.
  const credentialLimiter=rateLimit({windowMs:60000,limit:8,standardHeaders:'draft-7',legacyHeaders:false});
  const validateLimiter=rateLimit({windowMs:60000,limit:10,standardHeaders:'draft-7',legacyHeaders:false});
  const chatLimiter=rateLimit({windowMs:60000,limit:30,standardHeaders:'draft-7',legacyHeaders:false});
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

  router.post('/',authenticate,credentialLimiter,asyncRoute(async(req,res)=>{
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
    const connectionId=randomUUID();
    const encrypted=vaultProvider().encrypt(apiKey.trim(),{workspaceId,connectionId,provider});
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        'INSERT INTO provider_connections (id,workspace_id,owner_user_id,provider,display_name,base_url,organization_id,secret_ciphertext,secret_nonce,wrapped_data_key,encryption_key_version,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at',
        [connectionId,workspaceId,req.auth.userId,provider,label,template.baseUrl,organizationId||null,encrypted.secretCiphertext,encrypted.secretNonce,encrypted.wrappedDataKey,encrypted.encryptionKeyVersion,'needs_reconnect']
      );
      const connection=result.rows[0];
      await audit(db,req.auth.userId,workspaceId,'provider.credential_created',connection.id,{provider});
      return connection;
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({connection:safeConnection(row)});
  }));

  router.post('/:id/reconnect',authenticate,credentialLimiter,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,apiKey}=req.body||{};validateWorkspace(workspaceId);
    if(typeof apiKey!=='string'||!apiKey.trim()||Buffer.byteLength(apiKey.trim(),'utf8')>8192) {
      return res.status(400).json({error:{code:'INVALID_CREDENTIAL',message:'A valid provider API key is required.'}});
    }
    const row=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const existing=await findConnection(db,workspaceId,req.params.id);
      if(!existing) return null;
      if(!canManage(existing,req.auth.userId,membership.role)) {
        const error=new Error('You do not have permission to manage this provider connection.');error.status=403;error.code='FORBIDDEN';throw error;
      }
      const encrypted=vaultProvider().encrypt(apiKey.trim(),{workspaceId,connectionId:existing.id,provider:existing.provider});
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


  function providerUrl(row) {
    const config=PROVIDERS[row.provider];
    if(!config||row.base_url!==config.baseUrl) {
      const error=new Error('Provider endpoint is not in the supported allowlist.');
      error.status=400;error.code='UNSUPPORTED_PROVIDER_ENDPOINT';throw error;
    }
    return config.baseUrl;
  }

  async function loadCredential(userId,workspaceId,connectionId,{allowUnvalidated=false}={}) {
    return databaseContext.withWorkspaceTransaction(userId,workspaceId,async(db)=>{
      const result=await db.query(
        'SELECT id,workspace_id,provider,display_name,base_url,organization_id,status,secret_ciphertext,secret_nonce,wrapped_data_key,encryption_key_version FROM provider_connections WHERE workspace_id=$1 AND id=$2 LIMIT 1',
        [workspaceId,connectionId]
      );
      const row=result.rows[0];
      if(!row) return null;
      if(!allowUnvalidated&&row.status!=='connected') {
        const error=new Error('Validate this provider connection before using it.');
        error.status=409;error.code='PROVIDER_NOT_VALIDATED';throw error;
      }
      const secret=vaultProvider().decrypt({
        secretCiphertext:row.secret_ciphertext,
        secretNonce:row.secret_nonce,
        wrappedDataKey:row.wrapped_data_key,
        encryptionKeyVersion:row.encryption_key_version
      },{workspaceId:row.workspace_id,connectionId:row.id,provider:row.provider});
      return {row,secret,baseUrl:providerUrl(row)};
    });
  }

  function providerRequestHeaders(provider,secret) {
    if(provider==='gemini') return {'Content-Type':'application/json','x-goog-api-key':secret};
    if(provider==='anthropic') return {'Content-Type':'application/json','x-api-key':secret,'anthropic-version':'2023-06-01'};
    return {'Content-Type':'application/json','Authorization':'Bearer '+secret};
  }

  async function fetchProviderModels(provider,baseUrl,secret) {
    const headers=providerRequestHeaders(provider,secret);
    const modelsUrl=provider==='perplexity'?baseUrl+'/router/v1/models':baseUrl+'/models';
    const response=await fetchImpl(modelsUrl,{
      method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!response.ok) throw new Error('Provider model endpoint rejected validation.');
    const data=await response.json();
    if(provider==='gemini') {
      return (data.models||[])
        .filter((model)=>(model.supportedGenerationMethods||[]).includes('generateContent'))
        .map((model)=>({
          id:String(model.name||'').split('/').pop(),
          name:model.displayName||model.name,
          contextWindow:model.inputTokenLimit||null
        })).filter((model)=>model.id);
    }
    return (data.data||[]).map((model)=>({
      id:model.id,name:model.display_name||model.id,contextWindow:model.context_length||null
    })).filter((model)=>model.id);
  }

  function upstreamError() {
    const error=new Error('The provider rejected the request or is temporarily unavailable.');
    error.status=502;error.code='PROVIDER_UPSTREAM_ERROR';return error;
  }

  async function runProviderChat(provider,baseUrl,secret,{modelId,systemPrompt,userPrompt,jsonMode}) {
    const startedAt=Date.now();
    const headers=providerRequestHeaders(provider,secret);
    let response,data,text,inputTokens=null,outputTokens=null;
    try {
      if(provider==='gemini') {
        const body={
          contents:[{role:'user',parts:[{text:userPrompt}]}],
          ...(systemPrompt?{systemInstruction:{parts:[{text:systemPrompt}]}}:{}),
          generationConfig:{maxOutputTokens:4096,...(jsonMode?{responseMimeType:'application/json'}:{})}
        };
        response=await fetchImpl(baseUrl+'/models/'+encodeURIComponent(modelId)+':generateContent',{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        text=(data.candidates?.[0]?.content?.parts||[]).map((part)=>part.text||'').join('');
        inputTokens=data.usageMetadata?.promptTokenCount??null;
        outputTokens=data.usageMetadata?.candidatesTokenCount??null;
      } else if(provider==='anthropic') {
        const body={model:modelId,max_tokens:4096,messages:[{role:'user',content:userPrompt}],...(systemPrompt?{system:systemPrompt}:{})};
        response=await fetchImpl(baseUrl+'/messages',{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        text=(data.content||[]).map((part)=>part.text||'').join('');
        inputTokens=data.usage?.input_tokens??null;
        outputTokens=data.usage?.output_tokens??null;
      } else {
        const body={
          model:modelId,
          max_tokens:4096,
          messages:[...(systemPrompt?[{role:'system',content:systemPrompt}]:[]),{role:'user',content:userPrompt}],
          ...(jsonMode?{response_format:{type:'json_object'}}:{})
        };
        const chatPath=provider==='perplexity'?'/router/v1/chat/completions':'/chat/completions';
        response=await fetchImpl(baseUrl+chatPath,{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        const content=data.choices?.[0]?.message?.content;
        text=typeof content==='string'?content:Array.isArray(content)?content.map((part)=>part.text||'').join(''):'';
        inputTokens=data.usage?.prompt_tokens??null;
        outputTokens=data.usage?.completion_tokens??null;
      }
    } catch(error) {
      if(error.code==='PROVIDER_UPSTREAM_ERROR') throw error;
      throw upstreamError();
    }
    if(typeof text!=='string'||!text.trim()) throw upstreamError();
    return {
      text,inputTokens,outputTokens,tokensReported:inputTokens!==null||outputTokens!==null,
      latencyMs:Date.now()-startedAt
    };
  }

  router.post('/:id/validate',authenticate,validateLimiter,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    const credential=await loadCredential(req.auth.userId,workspaceId,req.params.id,{allowUnvalidated:true});
    if(!credential) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    const validationStartedAt=Date.now();
    let models;
    try {
      models=await fetchProviderModels(credential.row.provider,credential.baseUrl,credential.secret);
      if(models.length===0) throw new Error('Provider returned no models.');
    } catch {
      await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
        await db.query("UPDATE provider_connections SET status='needs_reconnect',last_validated_at=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,req.params.id]);
      });
      return res.status(422).json({error:{code:'PROVIDER_VALIDATION_FAILED',message:'The provider did not accept this credential. Check the key and try again.'}});
    }
    const updated=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        "UPDATE provider_connections SET status='connected',last_validated_at=now(),updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,provider,display_name,base_url,organization_id,status,last_validated_at,created_at,updated_at",
        [workspaceId,req.params.id]
      );
      await audit(db,req.auth.userId,workspaceId,'provider.validated',req.params.id,{provider:credential.row.provider,modelCount:models.length});
      return result.rows[0];
    });
    res.setHeader('Cache-Control','no-store');
    return res.json({connection:safeConnection(updated),modelCount:models.length,latencyMs:Date.now()-validationStartedAt});
  }));

  router.get('/:id/models',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const credential=await loadCredential(req.auth.userId,workspaceId,req.params.id);
    if(!credential) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    try {
      const models=await fetchProviderModels(credential.row.provider,credential.baseUrl,credential.secret);
      res.setHeader('Cache-Control','no-store');
      return res.json({models});
    } catch { throw upstreamError(); }
  }));

  router.post('/:id/chat',authenticate,chatLimiter,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req);
    const {workspaceId,modelId,systemPrompt='',userPrompt,jsonMode=false}=req.body||{};
    validateWorkspace(workspaceId);
    if(typeof modelId!=='string'||!/^[a-zA-Z0-9._:-]{1,200}$/.test(modelId)
      ||typeof userPrompt!=='string'||!userPrompt.trim()||userPrompt.length>100000
      ||typeof systemPrompt!=='string'||systemPrompt.length>50000
      ||typeof jsonMode!=='boolean') {
      return res.status(400).json({error:{code:'INVALID_CHAT_REQUEST',message:'The provider request is invalid or too large.'}});
    }
    const credential=await loadCredential(req.auth.userId,workspaceId,req.params.id);
    if(!credential) return res.status(404).json({error:{code:'CONNECTION_NOT_FOUND',message:'Provider connection not found.'}});
    const result=await runProviderChat(credential.row.provider,credential.baseUrl,credential.secret,{modelId,systemPrompt,userPrompt,jsonMode});
    res.setHeader('Cache-Control','no-store');
    return res.json(result);
  }));

  return router;
}
