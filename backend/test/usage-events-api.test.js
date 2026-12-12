import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { createUsageEventsRouter } from '../src/routes/usage-events.js';

function fixture(){
  const userId=randomUUID(),workspaceId=randomUUID(),secret='A'.repeat(64);
  const events=[0,1,2].map((index)=>({
    id:randomUUID(),run_id:randomUUID(),task_id:randomUUID(),attempt_number:1,route_index:0,
    provider_connection_id:randomUUID(),provider:'openai',model_id:'gpt-test',
    outcome:index===2?'unknown':'succeeded',usage_status:index===0?'reported':index===1?'missing':'partial',
    input_tokens:index===0?'12':null,output_tokens:index===0?'4':null,cached_input_tokens:null,
    cache_creation_input_tokens:null,reasoning_output_tokens:null,provider_total_tokens:null,
    http_status:index===2?null:200,latency_ms:index===2?null:25,error_code:index===2?'WORKER_LEASE_EXPIRED':null,
    started_at:new Date(Date.now()-index*1000),response_received_at:null,completed_at:null
  }));
  const db={async query(sql,values=[]){
    if(sql.includes('SELECT u.id,u.email,u.display_name'))return{rowCount:1,rows:[{id:userId,email:'user@key.test',display_name:'KEY User',email_verified_at:null,age_attested_at:new Date(),created_at:new Date()}]};
    if(sql.includes('SELECT w.id,w.name,m.role'))return{rowCount:1,rows:[{id:workspaceId,name:'Test Workspace',role:'owner'}]};
    if(sql.startsWith('UPDATE sessions'))return{rowCount:1,rows:[]};
    if(sql.includes('GROUP BY run_id'))return{rowCount:1,rows:[{run_id:events[0].run_id,provider_calls:3,provider_task_count:2,reported_events:1,partial_events:1,missing_events:1,unresolved_events:1,input_tokens:'12',output_tokens:'4',cached_input_tokens:null,last_activity:events[0].started_at,model_routes:['openai/gpt-test']}]};
    if(sql.includes('COUNT(*) FILTER'))return{rowCount:1,rows:[{total_events:3,reported_events:1,partial_events:1,missing_events:1,unresolved_events:1,priced_events:1,unpriced_events:2,known_estimated_cost_usd:'0.000012'}]};
    if(sql.includes('FROM provider_usage_events')&&sql.includes('ORDER BY started_at DESC'))return{rowCount:events.length,rows:events.slice(0,values[6])};
    throw new Error('Unexpected SQL in usage events test: '+sql);
  }};
  const databaseContext={
    async withUserTransaction(id,fn){assert.equal(id,userId);return fn(db);},
    async withWorkspaceTransaction(id,wid,fn){assert.equal(id,userId);assert.equal(wid,workspaceId);return fn(db,{role:'owner'});}
  };
  const app=express();app.use('/api/v1/usage-events',createUsageEventsRouter({databaseContext}));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:{code:error.code||'INTERNAL_ERROR',message:error.message}}));
  return{app,userId,workspaceId,secret,hash:createHash('sha256').update(secret).digest(),events};
}
async function withServer(fx,callback){
  const server=fx.app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  try{return await callback('http://127.0.0.1:'+server.address().port+'/api/v1/usage-events');}
  finally{await new Promise(resolve=>server.close(resolve));}
}

test('usage events API returns scoped, allowlisted telemetry and explicit coverage states',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret};
    const response=await fetch(base+'?workspaceId='+fx.workspaceId,{headers});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const body=await response.json();
    assert.deepEqual(body.summary,{totalEvents:3,reportedEvents:1,partialEvents:1,missingEvents:1,unresolvedEvents:1,pricedEvents:1,unpricedEvents:2,knownEstimatedCostUsd:0.000012,pricingCurrency:'USD'});
    assert.equal(body.events.length,3);
    assert.equal(body.runSummaries.length,1);
    assert.equal(body.runSummaries[0].providerCalls,3);
    assert.equal(body.runSummaries[0].providerTaskCount,2);
    assert.equal(body.runSummaries[0].inputTokens,12);
    assert.equal(body.runSummaries[0].outputTokens,4);
    assert.equal(body.runSummaries[0].missingEvents,1);
    assert.deepEqual(body.runSummaries[0].modelRoutes,['openai/gpt-test']);
    assert.equal(body.events[0].inputTokens,12);
    assert.equal(body.events[1].inputTokens,null);
    assert.equal(body.events[2].outcome,'unknown');
    assert.equal(body.events[2].errorCode,'WORKER_LEASE_EXPIRED');
    assert.equal(JSON.stringify(body).includes('prompt'),false);
    assert.equal(JSON.stringify(body).includes('secret'),false);
  });
});

test('usage events API rejects anonymous requests and invalid pagination filters',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const anonymous=await fetch(base+'?workspaceId='+fx.workspaceId);
    assert.equal(anonymous.status,401);
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret};
    const badLimit=await fetch(base+'?workspaceId='+fx.workspaceId+'&limit=1000',{headers});
    assert.equal(badLimit.status,400);
    assert.equal((await badLimit.json()).error.code,'INVALID_LIMIT');
    const badRun=await fetch(base+'?workspaceId='+fx.workspaceId+'&runId=not-a-uuid',{headers});
    assert.equal(badRun.status,400);
    assert.equal((await badRun.json()).error.code,'INVALID_RUN');
  });
});


test('usage events API applies ISO date range filters to both summary and event pages',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret};
    const from='2026-12-01T00:00:00.000Z';
    const to='2026-12-08T00:00:00.000Z';
    const response=await fetch(base+'?workspaceId='+fx.workspaceId+'&from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to),{headers});
    assert.equal(response.status,200);
    const body=await response.json();
    assert.deepEqual(body.filters,{from,to});
  });
});

test('usage events API rejects invalid and reversed date ranges',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret};
    const invalid=await fetch(base+'?workspaceId='+fx.workspaceId+'&from=not-a-date',{headers});
    assert.equal(invalid.status,400);
    assert.equal((await invalid.json()).error.code,'INVALID_DATE_FILTER');
    const reversed=await fetch(base+'?workspaceId='+fx.workspaceId+'&from=2026-12-08T00:00:00Z&to=2026-12-01T00:00:00Z',{headers});
    assert.equal(reversed.status,400);
    assert.equal((await reversed.json()).error.code,'INVALID_DATE_RANGE');
  });
});
