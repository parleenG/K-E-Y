import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { createWorkspaceRouter } from '../src/routes/workspace.js';

function fixture(){
  const userId=randomUUID(),workspaceId=randomUUID(),secret='workspace-test-session-secret-1234567890';
  const projects=[],agents=[],memories=[],audit=[];
  const db={async query(sql,values=[]){
    if(sql.includes('SELECT u.id,u.email,u.display_name'))return{rowCount:1,rows:[{id:userId,email:'user@key.test',display_name:'KEY User',email_verified_at:null,age_attested_at:new Date(),created_at:new Date()}]};
    if(sql.includes('SELECT w.id,w.name,m.role'))return{rowCount:1,rows:[{id:workspaceId,name:'Test Workspace',role:'owner'}]};
    if(sql.startsWith('UPDATE sessions'))return{rowCount:1,rows:[]};
    if(sql.includes('INSERT INTO projects')){const row={id:values[0],workspace_id:values[1],name:values[3],description:values[4],created_at:new Date(),updated_at:new Date()};projects.push(row);return{rowCount:1,rows:[row]};}
    if(sql.includes('SELECT id,workspace_id,name,description,created_at,updated_at FROM projects'))return{rowCount:projects.length,rows:projects.filter(p=>p.workspace_id===values[0])};
    if(sql.startsWith('UPDATE projects')){const row=projects.find(p=>p.workspace_id===values[0]&&p.id===values[1]);if(!row)return{rowCount:0,rows:[]};row.name=values[2]??row.name;row.description=values[3]??row.description;row.updated_at=new Date();return{rowCount:1,rows:[row]};}
    if(sql.includes('SELECT id FROM projects'))return{rowCount:projects.some(p=>p.workspace_id===values[0]&&p.id===values[1])?1:0,rows:[]};
    if(sql.includes('SELECT id FROM provider_connections'))return{rowCount:0,rows:[]};
    if(sql.includes('SELECT id,workspace_id,project_id,owner_user_id,source_type,content,metadata,created_at,updated_at FROM memory_items'))return{rowCount:memories.filter(m=>m.workspace_id===values[0]&&m.project_id===values[1]).length,rows:memories.filter(m=>m.workspace_id===values[0]&&m.project_id===values[1])};
    if(sql.includes('INSERT INTO memory_items')){const row={id:values[0],workspace_id:values[1],project_id:values[2],owner_user_id:values[3],source_type:'manual_project_decision',content:values[4],metadata:values[5],created_at:new Date(),updated_at:new Date()};memories.push(row);return{rowCount:1,rows:[row]};}
    if(sql.startsWith('UPDATE memory_items')){const row=memories.find(m=>m.workspace_id===values[0]&&m.project_id===values[1]&&m.id===values[2]);if(!row)return{rowCount:0,rows:[]};row.content=values[3];row.metadata={...(row.metadata||{}),...values[4]};row.updated_at=new Date();return{rowCount:1,rows:[row]};}
    if(sql.startsWith('DELETE FROM memory_items')){const index=memories.findIndex(m=>m.workspace_id===values[0]&&m.project_id===values[1]&&m.id===values[2]);if(index<0)return{rowCount:0,rows:[]};const [row]=memories.splice(index,1);return{rowCount:1,rows:[row]};}
    if(sql.includes('INSERT INTO agents')){const row={id:values[0],workspace_id:values[1],project_id:values[2],provider_connection_id:values[3],name:values[4],role:values[5],model_id:values[6],capability_tags:values[7],configuration:values[8],status:values[9],created_at:new Date(),updated_at:new Date()};agents.push(row);return{rowCount:1,rows:[row]};}
    if(sql.includes('SELECT id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at FROM agents WHERE workspace_id=$1 ORDER BY'))return{rowCount:agents.length,rows:agents.filter(a=>a.workspace_id===values[0])};
    if(sql.includes('SELECT id,workspace_id,project_id,provider_connection_id,name,role,model_id,capability_tags,configuration,status,created_at,updated_at FROM agents WHERE workspace_id=$1 AND id=$2 FOR UPDATE')){const row=agents.find(a=>a.workspace_id===values[0]&&a.id===values[1]);return{rowCount:row?1:0,rows:row?[row]:[]};}
    if(sql.startsWith('UPDATE agents')){const row=agents.find(a=>a.workspace_id===values[0]&&a.id===values[1]);if(!row)return{rowCount:0,rows:[]};Object.assign(row,{project_id:values[2],provider_connection_id:values[3],name:values[4],role:values[5],model_id:values[6],capability_tags:values[7],configuration:values[8],status:values[9],updated_at:new Date()});return{rowCount:1,rows:[row]};}
    if(sql.includes('INSERT INTO audit_logs')){audit.push({sql,values});return{rowCount:1,rows:[]};}
    throw new Error('Unexpected SQL in workspace test: '+sql);
  }};
  const databaseContext={
    async withUserTransaction(id,fn){assert.equal(id,userId);return fn(db);},
    async withWorkspaceTransaction(id,wid,fn){assert.equal(id,userId);assert.equal(wid,workspaceId);return fn(db,{role:'owner'});}
  };
  const app=express();app.use(express.json());app.use('/api/v1/workspace',createWorkspaceRouter({databaseContext}));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:{code:error.code||'INTERNAL_ERROR',message:error.message}}));
  return{app,userId,workspaceId,secret,projects,agents,memories,audit,hash:createHash('sha256').update(secret).digest()};
}

async function withServer(fx,callback){
  const server=fx.app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  try{return await callback('http://127.0.0.1:'+server.address().port+'/api/v1/workspace');}
  finally{await new Promise(resolve=>server.close(resolve));}
}

test('workspace API persists projects and specialist agents with scoped identifiers',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,origin:'http://localhost:5173','content-type':'application/json'};
    const projectResponse=await fetch(base+'/projects',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId,name:'KEY Core',description:'Persistent workspace'})});
    assert.equal(projectResponse.status,201);
    const project=(await projectResponse.json()).project;
    assert.match(project.id,/^[0-9a-f-]{36}$/i);
    assert.equal(project.name,'KEY Core');

    const listed=await fetch(base+'/projects?workspaceId='+fx.workspaceId,{headers});
    assert.equal(listed.status,200);
    assert.equal((await listed.json()).projects.length,1);

    const agentResponse=await fetch(base+'/agents',{method:'POST',headers,body:JSON.stringify({
      workspaceId:fx.workspaceId,name:'Security Auditor',role:'security',modelId:'model-auto',
      capabilities:['security','reasoning'],
      configuration:{description:'Reviews security boundaries',systemPrompt:'Check authorization and tenant isolation.',runtimeType:'native',preferredProviderId:'auto',preferredModelId:'auto'}
    })});
    assert.equal(agentResponse.status,201);
    const agent=(await agentResponse.json()).agent;
    assert.match(agent.id,/^[0-9a-f-]{36}$/i);
    assert.equal(agent.configuration.systemPrompt,'Check authorization and tenant isolation.');

    const agentList=await fetch(base+'/agents?workspaceId='+fx.workspaceId,{headers});
    assert.equal((await agentList.json()).agents.length,1);

    const update=await fetch(base+'/agents/'+agent.id,{method:'PATCH',headers,body:JSON.stringify({workspaceId:fx.workspaceId,status:'disabled',configuration:{systemPrompt:'Updated specialist rules.'}})});
    assert.equal(update.status,200);
    const updated=(await update.json()).agent;
    assert.equal(updated.status,'disabled');
    assert.equal(updated.configuration.systemPrompt,'Updated specialist rules.');
    assert.equal(updated.configuration.description,'Reviews security boundaries');

    const projectUpdate=await fetch(base+'/projects/'+project.id,{method:'PATCH',headers,body:JSON.stringify({workspaceId:fx.workspaceId,name:'KEY Platform'})});
    assert.equal(projectUpdate.status,200);
    assert.equal((await projectUpdate.json()).project.name,'KEY Platform');
    assert.equal(fx.audit.length,4);
  });
});

test('workspace API rejects unauthenticated access and credential-shaped agent configuration',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const anonymous=await fetch(base+'/projects?workspaceId='+fx.workspaceId);
    assert.equal(anonymous.status,401);
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,origin:'http://localhost:5173','content-type':'application/json'};
    const rejected=await fetch(base+'/agents',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId,name:'Unsafe',role:'worker',configuration:{apiKey:'must-never-be-stored-here'}})});
    assert.equal(rejected.status,400);
    assert.equal((await rejected.json()).error.code,'INVALID_AGENT_CONFIGURATION');
    assert.equal(fx.agents.length,0);
  });
});

test('project memory API persists, updates, lists and deletes tenant-scoped context entries',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,origin:'http://localhost:5173','content-type':'application/json'};
    const projectResponse=await fetch(base+'/projects',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId,name:'Memory Project',description:'Context persistence'})});
    const project=(await projectResponse.json()).project;
    const payload={workspaceId:fx.workspaceId,projectId:project.id,title:'Database decision',summary:'Use the existing project memory table and preserve workspace isolation.',category:'decision',source:'Architecture review'};
    const created=await fetch(base+'/memory',{method:'POST',headers,body:JSON.stringify(payload)});
    assert.equal(created.status,201);
    const memory=(await created.json()).memory;
    assert.equal(memory.title,payload.title);
    assert.equal(memory.summary,payload.summary);
    assert.equal(memory.category,'decision');
    assert.equal(memory.authority,'user_curated');
    assert.equal(memory.verificationStatus,'user_curated');

    const listed=await fetch(base+'/memory?workspaceId='+fx.workspaceId+'&projectId='+project.id,{headers});
    assert.equal(listed.status,200);
    const listedMemories=(await listed.json()).memories;
    assert.equal(listedMemories.length,1);
    assert.equal(listedMemories[0].authority,'user_curated');
    assert.equal(listedMemories[0].verificationStatus,'user_curated');

    const updated=await fetch(base+'/memory/'+memory.id,{method:'PATCH',headers,body:JSON.stringify({...payload,title:'Updated decision',summary:'Updated context summary.',category:'discovery'})});
    assert.equal(updated.status,200);
    const updatedMemory=(await updated.json()).memory;
    assert.equal(updatedMemory.title,'Updated decision');
    assert.equal(updatedMemory.category,'discovery');
    assert.equal(updatedMemory.authority,'user_curated');
    assert.equal(updatedMemory.verificationStatus,'user_curated');

    const generatedId=randomUUID();
    fx.memories.push({
      id:generatedId,workspace_id:fx.workspaceId,project_id:project.id,owner_user_id:fx.userId,
      source_type:'agent_handoff',content:'Unverified agent observation.',
      metadata:{title:'Agent handoff',category:'discovery',source:'Agent handoff',authority:'agent_generated',verificationStatus:'unverified',runId:'run-12345678',taskId:'task-12345678'},
      created_at:new Date(),updated_at:new Date()
    });
    const generatedUpdate=await fetch(base+'/memory/'+generatedId,{method:'PATCH',headers,body:JSON.stringify({
      workspaceId:fx.workspaceId,projectId:project.id,title:'Reviewed handoff',summary:'Edited but still unverified.',category:'discovery',source:'Agent handoff'
    })});
    assert.equal(generatedUpdate.status,200);
    const generatedMemory=(await generatedUpdate.json()).memory;
    assert.equal(generatedMemory.authority,'agent_generated');
    assert.equal(generatedMemory.verificationStatus,'unverified');
    assert.equal(generatedMemory.sourceRunId,'run-12345678');
    assert.equal(generatedMemory.sourceTaskId,'task-12345678');
    const generatedDelete=await fetch(base+'/memory/'+generatedId+'?workspaceId='+fx.workspaceId+'&projectId='+project.id,{method:'DELETE',headers});
    assert.equal(generatedDelete.status,200);

    const deleted=await fetch(base+'/memory/'+memory.id+'?workspaceId='+fx.workspaceId+'&projectId='+project.id,{method:'DELETE',headers});
    assert.equal(deleted.status,200);
    assert.equal((await deleted.json()).deleted,true);
    assert.equal(fx.memories.length,0);
  });
});

test('project memory API rejects credential-like content',async()=>{
  const fx=fixture();
  await withServer(fx,async(base)=>{
    const headers={cookie:'key_session='+fx.userId+'.'+fx.secret,origin:'http://localhost:5173','content-type':'application/json'};
    const projectResponse=await fetch(base+'/projects',{method:'POST',headers,body:JSON.stringify({workspaceId:fx.workspaceId,name:'Secret Test',description:''})});
    const project=(await projectResponse.json()).project;
    const response=await fetch(base+'/memory',{method:'POST',headers,body:JSON.stringify({
      workspaceId:fx.workspaceId,projectId:project.id,title:'Key',summary:'sk-abcdefghijklmnopqrstuvwxyz1234567890',category:'decision'
    })});
    assert.equal(response.status,400);
    assert.equal((await response.json()).error.code,'SECRET_LIKE_MEMORY');
    const bearer=await fetch(base+'/memory',{method:'POST',headers,body:JSON.stringify({
      workspaceId:fx.workspaceId,projectId:project.id,title:'Authorization',summary:'Bearer abcdefghijklmnopqrstuvwxyz0123456789',category:'decision'
    })});
    assert.equal(bearer.status,400);
    assert.equal((await bearer.json()).error.code,'SECRET_LIKE_MEMORY');
    assert.equal(fx.memories.length,0);
  });
});
