import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,createHash } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import { createDatabaseContext } from '../src/db/pool.js';
import { createProviderRouter } from '../src/routes/providers.js';

const {Pool}=pg;
test('provider API keeps keys only in the ephemeral broker and supports reconnect/renewal',{skip:!process.env.DATABASE_URL},async()=>{
  const admin=new Pool({connectionString:process.env.DATABASE_URL});
  const role='key_provider_ci_runtime',rolePassword='ci-provider-runtime-password';
  const userId=randomUUID(),workspaceId=randomUUID(),otherUserId=randomUUID(),otherWorkspaceId=randomUUID();
  const email='provider-'+userId+'@key-ci.invalid',otherEmail='other-'+otherUserId+'@key-ci.invalid';
  const sessionToken=randomUUID()+randomUUID();
  let runtime,server;
  const sessions=new Map();
  const ttlSeconds=86400;
  const scopeKey=({workspaceId:ws,connectionId})=>ws+':'+connectionId;
  const credentialBroker={
    async put(scope,secret){const expiresAt=Date.now()+ttlSeconds*1000;sessions.set(scopeKey(scope),{secret,expiresAt});return {expiresAt:new Date(expiresAt).toISOString(),ttlSeconds};},
    async get(scope){const item=sessions.get(scopeKey(scope));if(!item||item.expiresAt<=Date.now()){sessions.delete(scopeKey(scope));return null;}item.expiresAt=Date.now()+ttlSeconds*1000;return {secret:item.secret,expiresAt:new Date(item.expiresAt).toISOString(),ttlSeconds};},
    async inspect(scope){const item=sessions.get(scopeKey(scope));if(!item||item.expiresAt<=Date.now()){sessions.delete(scopeKey(scope));return null;}return {expiresAt:new Date(item.expiresAt).toISOString(),ttlSeconds:Math.ceil((item.expiresAt-Date.now())/1000)};},
    async renew(scope){return this.get(scope).then((session)=>session?{expiresAt:session.expiresAt,ttlSeconds:session.ttlSeconds}:null);},
    async remove(scope){return sessions.delete(scopeKey(scope))?1:0;}
  };
  const providerCalls=[];
  let forcedOpenAiModelStatus=0;
  let blockChatUntilAbort=false;
  let resolveChatStarted;
  const chatStarted=new Promise((resolve)=>{resolveChatStarted=resolve;});
  let chatAbortObserved=false;
  const fetchImpl=async(url,options)=>{
    const address=String(url);
    providerCalls.push({url:address,method:options.method,authorization:options.headers?.Authorization||options.headers?.['x-api-key']||options.headers?.['x-goog-api-key']});
    if(blockChatUntilAbort&&address.includes('/chat/completions')) {
      resolveChatStarted();
      return new Promise((_resolve,reject)=>{
        const abort=()=>{chatAbortObserved=true;reject(Object.assign(new Error('Aborted'),{name:'AbortError'}));};
        if(options.signal.aborted) abort();
        else options.signal.addEventListener('abort',abort,{once:true});
      });
    }
    if(address.includes('api.openai.com')&&options.method==='GET'&&forcedOpenAiModelStatus) return new Response('provider unavailable',{status:forcedOpenAiModelStatus});
    if(address.includes('generativelanguage.googleapis.com')) {
      if(options.method==='GET')return new Response(JSON.stringify({models:[{name:'models/gemini-2.0-flash',displayName:'Gemini 2.0 Flash',supportedGenerationMethods:['generateContent'],inputTokenLimit:100000}]}),{status:200});
      return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'Gemini mock response'}]}}],usageMetadata:{promptTokenCount:9,candidatesTokenCount:4}}),{status:200});
    }
    if(address.includes('api.anthropic.com')) {
      if(options.method==='GET')return new Response(JSON.stringify({data:[{id:'claude-sonnet-4',display_name:'Claude Sonnet 4'}]}),{status:200});
      return new Response(JSON.stringify({content:[{type:'text',text:'Anthropic mock response'}],usage:{input_tokens:11,output_tokens:6}}),{status:200});
    }
    if(options.method==='GET')return new Response(JSON.stringify({data:[{id:'gpt-4.1-mini'}]}),{status:200});
    return new Response(JSON.stringify({choices:[{message:{content:'Mocked provider response'}}],usage:{prompt_tokens:12,completion_tokens:5}}),{status:200});
  };
  try {
    await admin.query("DO $$ BEGIN CREATE ROLE key_provider_ci_runtime LOGIN PASSWORD 'ci-provider-runtime-password' NOSUPERUSER NOBYPASSRLS; EXCEPTION WHEN duplicate_object THEN ALTER ROLE key_provider_ci_runtime WITH LOGIN PASSWORD 'ci-provider-runtime-password' NOSUPERUSER NOBYPASSRLS; END $$");
    const dbName=new URL(process.env.DATABASE_URL).pathname.slice(1).replaceAll('"','""');
    await admin.query('GRANT CONNECT ON DATABASE "'+dbName+'" TO '+role);
    await admin.query('GRANT key_app_runtime TO '+role);
    await admin.query('GRANT USAGE ON SCHEMA public TO '+role);
    await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO '+role);
    await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO '+role);
    await admin.query('INSERT INTO users (id,email,display_name,age_attested_at,age_policy_version) VALUES ($1,$2,$3,now(),$4),($5,$6,$7,now(),$4)',[userId,email,'Provider Test','18-plus-v1',otherUserId,otherEmail,'Other User']);
    await admin.query('INSERT INTO workspaces (id,name,slug,owner_user_id,plan_code) VALUES ($1,$2,$3,$4,$9),($5,$6,$7,$8,$9)',[workspaceId,'Provider Workspace','provider-'+userId,userId,otherWorkspaceId,'Other Workspace','other-'+otherUserId,otherUserId,'ultimate']);
    await admin.query('INSERT INTO workspace_memberships (workspace_id,user_id,role,status) VALUES ($1,$2,$3,$4),($5,$6,$3,$4)',[workspaceId,userId,'owner','active',otherWorkspaceId,otherUserId]);
    await admin.query("INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '1 hour')",[userId,createHash('sha256').update(sessionToken).digest()]);
    const runtimeUrl=new URL(process.env.DATABASE_URL);runtimeUrl.username=role;runtimeUrl.password=rolePassword;
    runtime=new Pool({connectionString:runtimeUrl.toString(),max:3});
    const databaseContext=createDatabaseContext(runtime);
    const app=express();app.use(express.json());
    app.use('/api/v1/providers',createProviderRouter({databaseContext,credentialBroker,fetchImpl,rateLimitFactory:()=> (_req,_res,next)=>next()}));
    app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:{code:error.code||'ERROR',message:error.message}}));
    server=app.listen(0,'127.0.0.1');
    await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
    const base='http://127.0.0.1:'+server.address().port+'/api/v1/providers';
    const cookie='key_session='+userId+'.'+sessionToken;
    const headers={cookie,origin:'http://localhost:5173','content-type':'application/json'};
    const apiKey='sk-test-very-private-provider-secret';

    const created=await fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,provider:'openai',displayName:'Primary OpenAI',apiKey})});
    assert.equal(created.status,201);
    const createdBody=await created.json();
    assert.equal(createdBody.connection.status,'needs_reconnect');
    assert.equal(JSON.stringify(createdBody).includes(apiKey),false);
    const connectionId=createdBody.connection.id;
    assert.equal(sessions.get(scopeKey({workspaceId,connectionId})).secret,apiKey);

    const secretColumns=await admin.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='provider_connections' AND column_name=ANY($1::text[])",[['secret_ciphertext','secret_nonce','wrapped_data_key','encryption_key_version']]);
    assert.equal(secretColumns.rowCount,0,'provider_connections must not contain credential material columns');

    const validation=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(validation.status,200);
    const validationBody=await validation.json();
    assert.equal(validationBody.connection.status,'connected');
    assert.ok(validationBody.connection.credentialExpiresAt);
    assert.equal(validationBody.modelCount,1);
    assert.equal(providerCalls[0].authorization,'Bearer '+apiKey);

    forcedOpenAiModelStatus=503;
    const temporaryValidation=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(temporaryValidation.status,503);
    const temporaryBody=await temporaryValidation.json();
    assert.equal(temporaryBody.error.code,'PROVIDER_UPSTREAM_ERROR');
    assert.ok(temporaryBody.connection.credentialExpiresAt);
    assert.equal(sessions.get(scopeKey({workspaceId,connectionId})).secret,apiKey,'temporary provider outage must not discard a valid key');
    forcedOpenAiModelStatus=0;

    const models=await fetch(base+'/'+connectionId+'/models?workspaceId='+workspaceId,{headers:{cookie}});
    assert.equal(models.status,200);
    assert.equal((await models.json()).models[0].id,'gpt-4.1-mini');

    const chat=await fetch(base+'/'+connectionId+'/chat',{method:'POST',headers,body:JSON.stringify({workspaceId,modelId:'gpt-4.1-mini',userPrompt:'Say hello',systemPrompt:'Be concise'})});
    assert.equal(chat.status,200);
    const chatBody=await chat.json();
    assert.equal(chatBody.text,'Mocked provider response');
    assert.equal(chatBody.inputTokens,12);
    assert.equal(chatBody.outputTokens,5);

    blockChatUntilAbort=true;
    const chatController=new AbortController();
    const pendingChat=fetch(base+'/'+connectionId+'/chat',{
      method:'POST',headers,signal:chatController.signal,
      body:JSON.stringify({workspaceId,modelId:'gpt-4.1-mini',userPrompt:'This request should be cancelled.'})
    });
    await chatStarted;
    chatController.abort();
    await assert.rejects(pendingChat,{name:'AbortError'});
    await new Promise((resolve)=>setTimeout(resolve,25));
    assert.equal(chatAbortObserved,true,'client cancellation must abort the upstream provider request');
    blockChatUntilAbort=false;

    const renewed=await fetch(base+'/'+connectionId+'/session/renew',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(renewed.status,200);
    assert.ok((await renewed.json()).credentialExpiresAt);

    const listed=await fetch(base+'?workspaceId='+workspaceId,{headers:{cookie}});
    assert.equal(listed.status,200);
    const listedBody=await listed.json();
    assert.equal(listedBody.connections.length,1);
    assert.equal(listedBody.connections[0].status,'connected');
    assert.ok(listedBody.connections[0].credentialExpiresAt);
    assert.equal(JSON.stringify(listedBody).includes(apiKey),false);

    const denied=await fetch(base+'?workspaceId='+otherWorkspaceId,{headers:{cookie}});
    assert.equal(denied.status,403);

    const disabled=await fetch(base+'/'+connectionId+'/disable',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(disabled.status,200);
    assert.equal(sessions.has(scopeKey({workspaceId,connectionId})),false);
    assert.equal((await disabled.json()).connection.status,'disabled');
    const enabled=await fetch(base+'/'+connectionId+'/enable',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(enabled.status,200);
    assert.equal((await enabled.json()).connection.status,'needs_reconnect');

    const expiredValidation=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(expiredValidation.status,409);
    assert.equal((await expiredValidation.json()).error.code,'CREDENTIAL_SESSION_EXPIRED');

    const replacement='sk-test-replaced-credential';
    const reconnected=await fetch(base+'/'+connectionId+'/reconnect',{method:'POST',headers,body:JSON.stringify({workspaceId,apiKey:replacement})});
    assert.equal(reconnected.status,200);
    const revalidate=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(revalidate.status,200);
    assert.equal(providerCalls.at(-1).authorization,'Bearer '+replacement);

    forcedOpenAiModelStatus=401;
    const rejectedKey=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(rejectedKey.status,422);
    assert.equal((await rejectedKey.json()).error.code,'PROVIDER_VALIDATION_FAILED');
    assert.equal(sessions.has(scopeKey({workspaceId,connectionId})),false,'invalid provider keys must be removed from volatile memory');
    forcedOpenAiModelStatus=0;
    const finalKey='sk-test-final-credential';
    const finalReconnect=await fetch(base+'/'+connectionId+'/reconnect',{method:'POST',headers,body:JSON.stringify({workspaceId,apiKey:finalKey})});
    assert.equal(finalReconnect.status,200);
    const finalValidation=await fetch(base+'/'+connectionId+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(finalValidation.status,200);
    assert.equal(providerCalls.at(-1).authorization,'Bearer '+finalKey);

    const geminiKey='AIza-test-gemini-secret';
    const geminiCreated=await fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,provider:'gemini',apiKey:geminiKey})});
    assert.equal(geminiCreated.status,201);
    const geminiConnection=(await geminiCreated.json()).connection;
    const geminiValidation=await fetch(base+'/'+geminiConnection.id+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(geminiValidation.status,200);
    assert.equal(providerCalls.find((call)=>call.authorization===geminiKey)?.method,'GET');

    const anthropicKey='sk-ant-test-anthropic-secret';
    const anthropicCreated=await fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,provider:'anthropic',apiKey:anthropicKey})});
    assert.equal(anthropicCreated.status,201);
    const anthropicConnection=(await anthropicCreated.json()).connection;
    const anthropicValidation=await fetch(base+'/'+anthropicConnection.id+'/validate',{method:'POST',headers,body:JSON.stringify({workspaceId})});
    assert.equal(anthropicValidation.status,200);
    assert.equal(providerCalls.find((call)=>call.authorization===anthropicKey)?.method,'GET');

    // Downgrades preserve existing connections but prevent new integrations above the new plan limit.
    await admin.query("UPDATE workspaces SET plan_code='free' WHERE id=$1",[workspaceId]);
    const afterDowngrade=await fetch(base+'?workspaceId='+workspaceId,{headers:{cookie}});
    assert.equal(afterDowngrade.status,200);
    const downgradedBody=await afterDowngrade.json();
    assert.equal(downgradedBody.connections.length,3,'downgrade must preserve existing provider connections');
    assert.equal(downgradedBody.entitlements.planCode,'free');
    assert.equal(downgradedBody.entitlements.integrationLimit,2);
    assert.equal(downgradedBody.entitlements.connectedIntegrations,3);
    const blockedAfterDowngrade=await fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,provider:'deepseek',apiKey:'sk-test-downgrade-block'})});
    assert.equal(blockedAfterDowngrade.status,409);
    assert.equal((await blockedAfterDowngrade.json()).error.code,'PROVIDER_INTEGRATION_LIMIT_REACHED');

    await fetch(base+'/'+geminiConnection.id+'?workspaceId='+workspaceId,{method:'DELETE',headers:{cookie,origin:'http://localhost:5173'}});
    await fetch(base+'/'+anthropicConnection.id+'?workspaceId='+workspaceId,{method:'DELETE',headers:{cookie,origin:'http://localhost:5173'}});
    const deleted=await fetch(base+'/'+connectionId+'?workspaceId='+workspaceId,{method:'DELETE',headers:{cookie,origin:'http://localhost:5173'}});
    assert.equal(deleted.status,204);
    assert.equal(sessions.has(scopeKey({workspaceId,connectionId})),false);
    const after=await fetch(base+'?workspaceId='+workspaceId,{headers:{cookie}});
    assert.equal((await after.json()).connections.length,0);

    // Concurrent Free-plan requests must serialize on the workspace row: only two may succeed.
    const concurrentProviders=['openai','deepseek','groq'];
    const concurrentResults=await Promise.all(concurrentProviders.map((provider)=>fetch(base,{method:'POST',headers,body:JSON.stringify({workspaceId,provider,apiKey:'sk-test-concurrent-'+provider})})));
    assert.deepEqual(concurrentResults.map((response)=>response.status).sort(),[201,201,409]);
    const concurrentDenial=await Promise.all(concurrentResults.filter((response)=>response.status===409).map((response)=>response.json()));
    assert.equal(concurrentDenial[0].error.code,'PROVIDER_INTEGRATION_LIMIT_REACHED');
    const finalList=await fetch(base+'?workspaceId='+workspaceId,{headers:{cookie}});
    const finalListBody=await finalList.json();
    assert.equal(finalListBody.connections.length,2);
    assert.equal(finalListBody.entitlements.planCode,'free');
    assert.equal(finalListBody.entitlements.integrationLimit,2);
    assert.equal(finalListBody.entitlements.connectedIntegrations,2);
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    if(runtime)await runtime.end();
    await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
    await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);
    await admin.end();
  }
});
