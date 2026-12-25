import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderTaskExecutor } from '../src/workers/provider-task-executor.js';
import { encryptProviderSecret } from '../src/security/provider-credentials.js';

process.env.KEY_BYOK_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64url');

const rows = {
  'provider-1': { id:'provider-1',workspace_id:'workspace-1',provider:'openai',base_url:'https://api.openai.com/v1',status:'connected',...encryptProviderSecret('primary-secret',{workspaceId:'workspace-1',connectionId:'provider-1'}) },
  'provider-2': { id:'provider-2',workspace_id:'workspace-1',provider:'deepseek',base_url:'https://api.deepseek.com/v1',status:'connected',...encryptProviderSecret('fallback-secret',{workspaceId:'workspace-1',connectionId:'provider-2'}) }
};
const databaseContext = {
  async withWorkspaceTransaction(_userId,_workspaceId,operation) {
    return operation({ async query(_sql,params) { return { rows: rows[params?.[1]] ? [rows[params[1]]] : [] }; } });
  }
};
const credentialBroker = {
  async get({connectionId}) {
    return { secret: connectionId === 'provider-1' ? 'primary-secret' : 'fallback-secret' };
  }
};
const baseTask = {
  id:'task-1',attempt:1,providerConnectionId:'provider-1',title:'Summarize source',
  instructions:'Be concise.',input:{modelId:'gpt-test',source:'example'}
};

function fakeLedger(events) {
  let nextId=0;
  return {
    async beginAttempt(input) {
      const event={id:'usage-'+(++nextId),outcome:'started',...input};
      events.push({type:'started',event});
      return event;
    },
    async finishAttempt(input) {
      events.push({type:'finished',event:input});
      return true;
    }
  };
}

test('provider executor records successful usage without storing prompt, output, or credentials', async () => {
  const events=[];
  const execute=createProviderTaskExecutor({
    databaseContext,usageLedger:fakeLedger(events),
    fetchImpl:async()=>new Response(JSON.stringify({
      choices:[{message:{content:'A concise result.'}}],
      usage:{prompt_tokens:15,completion_tokens:6,total_tokens:21,prompt_tokens_details:{cached_tokens:4},completion_tokens_details:{reasoning_tokens:2}}
    }),{status:200,headers:{'content-type':'application/json'}})
  });
  const result=await execute({userId:'user-1',workspaceId:'workspace-1',runId:'run-1',task:baseTask});
  assert.equal(result.inputTokens,15);
  assert.equal(result.outputTokens,6);
  assert.equal(result.cachedInputTokens,4);
  assert.equal(result.reasoningOutputTokens,2);
  assert.equal(events.length,2);
  assert.equal(events[0].event.routeIndex,0);
  assert.equal(events[1].event.outcome,'succeeded');
  assert.equal(events[1].event.usage.inputTokens,15);
  assert.equal(JSON.stringify(events).includes('primary-secret'),false);
  assert.equal(JSON.stringify(events).includes('A concise result.'),false);
  assert.equal(JSON.stringify(events).includes('example'),false);
});

test('provider executor records failed primary and successful fallback attempts separately', async () => {
  const events=[];
  let calls=0;
  const execute=createProviderTaskExecutor({
    databaseContext,credentialBroker,usageLedger:fakeLedger(events),
    fetchImpl:async()=>{
      calls++;
      if(calls===1) return new Response('rate limited',{status:429});
      return new Response(JSON.stringify({
        choices:[{message:{content:'Fallback result.'}}],
        usage:{prompt_tokens:9,completion_tokens:5}
      }),{status:200,headers:{'content-type':'application/json'}});
    }
  });
  const result=await execute({
    userId:'user-1',workspaceId:'workspace-1',runId:'run-1',
    task:{...baseTask,input:{...baseTask.input,fallbackRoutes:[{providerConnectionId:'provider-2',providerType:'deepseek',modelId:'deepseek-chat'}]}}
  });
  assert.equal(result.provider,'deepseek');
  const finished=events.filter((event)=>event.type==='finished');
  assert.equal(finished.length,2);
  assert.equal(finished[0].event.outcome,'failed');
  assert.equal(finished[0].event.httpStatus,429);
  assert.equal(finished[1].event.outcome,'succeeded');
  assert.equal(finished[1].event.usage.inputTokens,9);
});

test('provider executor fails closed when usage persistence cannot be finalized', async () => {
  let calls=0;
  const usageLedger={
    async beginAttempt(){return {id:'usage-1',outcome:'started'};},
    async finishAttempt(){throw new Error('database unavailable');}
  };
  const execute=createProviderTaskExecutor({
    databaseContext,usageLedger,
    fetchImpl:async()=>{calls++;return new Response('rate limited',{status:429});}
  });
  await assert.rejects(
    ()=>execute({
      userId:'user-1',workspaceId:'workspace-1',runId:'run-1',
      task:{...baseTask,input:{...baseTask.input,fallbackRoutes:[{providerConnectionId:'provider-2',providerType:'deepseek',modelId:'deepseek-chat'}]}}
    }),
    {code:'USAGE_LEDGER_WRITE_FAILED'}
  );
  assert.equal(calls,1);
});
