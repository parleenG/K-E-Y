import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { createMaxIndexRouter } from '../src/routes/max-index.js';

function fixture(){
  const userId=randomUUID(),workspaceId=randomUUID(),secret='A'.repeat(64);
  let saved=null;
  let projectName='Demo';
  const db={async query(sql,values=[]){
    if(sql.includes('SELECT u.id,u.email,u.display_name'))return{rowCount:1,rows:[{id:userId,email:'user@key.test',display_name:'KEY User',email_verified_at:null,age_attested_at:new Date(),created_at:new Date()}]};
    if(sql.startsWith('UPDATE sessions'))return{rowCount:1,rows:[]};
    if(sql.includes('FROM public.max_subscriptions'))return{rowCount:1,rows:[{plan_code:'pro',subscription_status:'active',current_period_end:new Date(Date.now()+86400000)}]};
    if(sql.includes('SELECT w.id,w.name,m.role'))return{rowCount:1,rows:[{id:workspaceId,name:'Test Workspace',role:'owner'}]};
    if(sql.includes('SELECT snapshot FROM public.max_workspace_indexes')){assert.equal(values[1],userId);return{rowCount:saved?1:0,rows:saved?[{snapshot:saved.snapshot}]:[]};}
    if(sql.includes('FROM public.projects WHERE'))return{rowCount:1,rows:[{id:'project-1',name:projectName,created_at:new Date('2026-12-01T00:00:00Z'),updated_at:new Date('2026-12-02T00:00:00Z')}]};
    if(sql.includes('FROM public.agents WHERE'))return{rowCount:1,rows:[{id:'agent-1',project_id:'project-1',name:'Planner',role:'planner',model_id:'model-a',status:'idle',updated_at:new Date('2026-12-02T00:00:00Z')}]};
    if(sql.includes('FROM public.runs WHERE'))return{rowCount:1,rows:[{id:'run-1',project_id:'project-1',status:'completed',created_at:new Date('2026-12-01T00:00:00Z'),updated_at:new Date('2026-12-02T00:00:00Z'),started_at:null,completed_at:null}]};
    if(sql.includes('FROM public.run_tasks t'))return{rowCount:1,rows:[{id:'task-1',run_id:'run-1',task_key:'plan',status:'completed',assigned_agent_id:'agent-1',attempt_count:1,updated_at:new Date('2026-12-02T00:00:00Z')}]};
    if(sql.includes('FROM public.build_artifacts WHERE'))return{rowCount:1,rows:[{id:'build-1',project_id:'project-1',status:'active',current_version:1,created_at:new Date('2026-12-01T00:00:00Z'),updated_at:new Date('2026-12-02T00:00:00Z')}]};
    if(sql.includes('FROM public.chat_sessions WHERE'))return{rowCount:1,rows:[{id:'session-1',project_id:'project-1',created_at:new Date('2026-12-01T00:00:00Z'),updated_at:new Date('2026-12-02T00:00:00Z')}]};
    if(sql.includes('FROM public.run_events WHERE'))return{rowCount:1,rows:[{id:'1',run_id:'run-1',task_id:'task-1',event_type:'task_completed',created_at:new Date('2026-12-02T00:00:00Z'),message:'must-not-leak',payload:{secret:'must-not-leak'}}]};
    if(sql.includes('FROM public.provider_connections WHERE'))return{rowCount:1,rows:[{id:'provider-1',provider:'openai',status:'connected',created_at:new Date('2026-12-01T00:00:00Z'),updated_at:new Date('2026-12-02T00:00:00Z'),secret_ciphertext:'must-not-leak'}]};
    if(sql.includes('FROM public.memory_items'))return{rowCount:1,rows:[{scope:'project',count:2}]};
    if(sql.includes('INSERT INTO public.max_workspace_indexes')){assert.equal(values[1],userId);saved={snapshot:JSON.parse(values[2]),contentHash:values[3]};return{rowCount:1,rows:[{content_hash:values[3],indexed_items:values[4],source_watermarks:JSON.parse(values[5]),last_indexed_at:new Date('2026-12-12T00:00:00Z')}]};}
    if(sql.includes('SELECT snapshot,content_hash,indexed_items')){assert.equal(values[1],userId);return{rowCount:saved?1:0,rows:saved?[{snapshot:saved.snapshot,content_hash:saved.contentHash,indexed_items:8,source_watermarks:{},last_indexed_at:new Date('2026-12-12T00:00:00Z')}]:[]};}
    throw new Error('Unexpected SQL in MAX index test: '+sql);
  }};
  const databaseContext={
    async withUserTransaction(id,fn){assert.equal(id,userId);return fn(db);},
    async withWorkspaceTransaction(id,wid,fn){assert.equal(id,userId);assert.equal(wid,workspaceId);return fn(db,{role:'owner'});}
  };
  const app=express();app.use(express.json());app.use('/api/v1/max/index',createMaxIndexRouter({databaseContext}));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:{code:error.code||'INTERNAL_ERROR',message:error.message}}));
  return{app,userId,workspaceId,secret,databaseContext,getSaved:()=>saved,setProjectName:(value)=>{projectName=value;}};
}
async function withServer(fx,callback){
  const server=fx.app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  try{return await callback('http://127.0.0.1:'+server.address().port+'/api/v1/max/index');}
  finally{await new Promise(resolve=>server.close(resolve));}
}

test('MAX index API scans tenant metadata, stores an index and returns change counts',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,'content-type':'application/json'};
    const response=await fetch(base+'/scan',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId})});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const body=await response.json();
    assert.equal(body.index.counts.projects,1);
    assert.equal(body.index.counts.agents,1);
    assert.equal(body.index.counts.tasks,1);
    assert.equal(body.index.changeTotals.added,8);
    const serialized=JSON.stringify(body);
    assert.equal(serialized.includes('must-not-leak'),false);
    assert.equal(serialized.includes('secret_ciphertext'),false);
    assert.equal(fx.getSaved().snapshot.chatSessions[0].id,'session-1');
    const read=await fetch(base+'?workspaceId='+fx.workspaceId,{headers});
    assert.equal(read.status,200);
    assert.equal((await read.json()).index.contentHash,body.index.contentHash);
    fx.setProjectName('Demo renamed');
    const second=await fetch(base+'/scan',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId})});
    assert.equal(second.status,200);
    const changed=(await second.json()).index;
    assert.equal(changed.changeTotals.updated,1);
    assert.equal(changed.changeTotals.added,0);
    assert.notEqual(changed.contentHash,body.index.contentHash);
  });
});

test('MAX index API refuses anonymous and malformed workspace requests',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const anonymous=await fetch(base+'/scan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspaceId:fx.workspaceId})});
    assert.equal(anonymous.status,401);
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,'content-type':'application/json'};
    const invalid=await fetch(base+'/scan',{method:'POST',headers,body:JSON.stringify({workspaceId:'not-a-uuid'})});
    assert.equal(invalid.status,400);
    assert.equal((await invalid.json()).error.code,'INVALID_WORKSPACE');
  });
});
