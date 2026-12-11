import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { createProjectRouter } from '../src/routes/projects.js';
import { createAgentRouter } from '../src/routes/agents.js';

const userId=randomUUID();
const workspaceId=randomUUID();
const secret=randomBytes(32).toString('base64url');
const tokenHash=createHash('sha256').update(secret).digest();
const projects=new Map();
const agents=new Map();
const providers=new Set();

function result(rows=[]){return{rows,rowCount:rows.length};}
const databaseContext={
 async withUserTransaction(_userId,operation){
  return operation({async query(sql,params=[]){
   if(sql.includes('FROM sessions s JOIN users u'))return result([{id:userId,email:'member@example.invalid',display_name:'Workspace Member',email_verified_at:new Date(),age_attested_at:new Date(),created_at:new Date()}]);
   if(sql.startsWith('UPDATE sessions SET last_seen_at'))return result([]);
   if(sql.includes('FROM workspace_memberships m JOIN workspaces w'))return result([{id:workspaceId,name:'Test Workspace',role:'owner'}]);
   throw new Error('Unexpected auth query: '+sql);
  }});
 },
 async withWorkspaceTransaction(_userId,requestedWorkspace,operation){
  if(requestedWorkspace!==workspaceId){const error=new Error('workspace access denied');error.status=403;error.code='WORKSPACE_ACCESS_DENIED';throw error;}
  return operation({async query(sql,params=[]){
   if(sql.includes('FROM projects WHERE workspace_id=$1 ORDER BY'))return result([...projects.values()].filter((p)=>p.workspace_id===params[0]));
   if(sql.startsWith('INSERT INTO projects')){const row={id:params[0],workspace_id:params[1],created_by:params[2],name:params[3],description:params[4],created_at:new Date(),updated_at:new Date()};projects.set(row.id,row);return result([row]);}
   if(sql.startsWith('SELECT id,created_by FROM projects')){const row=projects.get(params[1]);return result(row&&row.workspace_id===params[0]?[row]:[]);}
   if(sql.startsWith('UPDATE projects SET')){const row=projects.get(params[1]);if(!row||row.workspace_id!==params[0])return result([]);row.name=params[2]??row.name;row.description=params[3]??row.description;row.updated_at=new Date();return result([row]);}
   if(sql.includes('FROM agents WHERE workspace_id=$1 AND project_id IS NULL ORDER BY'))return result([...agents.values()].filter((a)=>a.workspace_id===params[0]));
   if(sql.startsWith('SELECT id FROM provider_connections'))return result(providers.has(params[1])?[{id:params[1]}]:[]);
   if(sql.startsWith('INSERT INTO agents')){const row={id:params[0],workspace_id:params[1],project_id:null,provider_connection_id:params[2],name:params[3],role:params[4],model_id:params[5],capability_tags:params[6],configuration:JSON.parse(params[7]),status:params[8],created_at:new Date(),updated_at:new Date()};agents.set(row.id,row);return result([row]);}
   if(sql.startsWith('SELECT id,name,role,provider_connection_id,model_id,capability_tags,configuration,status FROM agents')){const row=agents.get(params[1]);return result(row&&row.workspace_id===params[0]?[row]:[]);}
   if(sql.startsWith('UPDATE agents SET')){const row=agents.get(params[1]);if(!row||row.workspace_id!==params[0])return result([]);Object.assign(row,{name:params[2],role:params[3],provider_connection_id:params[4],model_id:params[5],capability_tags:params[6],configuration:JSON.parse(params[7]),status:params[8],updated_at:new Date()});return result([row]);}
   throw new Error('Unexpected workspace query: '+sql);
  }},{role:'owner'});
 }
};

test('authenticated workspace members can persist projects and agent profiles',async(t)=>{
 const app=express();app.use(express.json());
 app.use('/api/v1/projects',createProjectRouter({databaseContext}));
 app.use('/api/v1/agents',createAgentRouter({databaseContext}));
 const server=app.listen(0);t.after(()=>new Promise((resolve)=>server.close(resolve)));
 const address=server.address();
 const base='http://127.0.0.1:'+address.port;
 const headers={cookie:'key_session='+encodeURIComponent(userId+'.'+secret),'content-type':'application/json'};
 const request=async(path,options={})=>{const response=await fetch(base+path,{...options,headers:{...headers,...options.headers}});const body=response.status===204?null:await response.json();return{response,body};};

 const createdProject=await request('/api/v1/projects',{method:'POST',body:JSON.stringify({workspaceId,name:'Persistent Project',description:'Project scope survives browser sessions.'})});
 assert.equal(createdProject.response.status,201);
 assert.equal(createdProject.body.project.name,'Persistent Project');
 const listedProjects=await request('/api/v1/projects?workspaceId='+workspaceId);
 assert.equal(listedProjects.body.projects.length,1);
 assert.equal(listedProjects.body.projects[0].id,createdProject.body.project.id);

 const updatedProject=await request('/api/v1/projects/'+createdProject.body.project.id,{method:'PATCH',body:JSON.stringify({workspaceId,name:'Updated Project'})});
 assert.equal(updatedProject.response.status,200);
 assert.equal(updatedProject.body.project.name,'Updated Project');
 assert.equal(updatedProject.body.project.description,'Project scope survives browser sessions.');

 const createdAgent=await request('/api/v1/agents',{method:'POST',body:JSON.stringify({
  workspaceId,name:'Security Auditor',role:'security',capabilities:['security','analysis'],modelId:'model-x',
  configuration:{description:'Audits trust boundaries.',systemPrompt:'Inspect authorization and tenant isolation.',preferredProviderId:'auto',preferredModelId:'model-x',enabled:true}
 })});
 assert.equal(createdAgent.response.status,201);
 assert.equal(createdAgent.body.agent.systemPrompt,'Inspect authorization and tenant isolation.');
 assert.equal(createdAgent.body.agent.capabilities.length,2);

 const listedAgents=await request('/api/v1/agents?workspaceId='+workspaceId);
 assert.equal(listedAgents.body.agents.length,1);
 assert.equal(listedAgents.body.agents[0].id,createdAgent.body.agent.id);

 const updatedAgent=await request('/api/v1/agents/'+createdAgent.body.agent.id,{method:'PATCH',body:JSON.stringify({
  workspaceId,configuration:{enabled:false,systemPrompt:'Updated safe instructions.'}
 })});
 assert.equal(updatedAgent.response.status,200);
 assert.equal(updatedAgent.body.agent.enabled,false);
 assert.equal(updatedAgent.body.agent.systemPrompt,'Updated safe instructions.');

 agents.get(createdAgent.body.agent.id).status='paused';
 const editPausedAgent=await request('/api/v1/agents/'+createdAgent.body.agent.id,{method:'PATCH',body:JSON.stringify({
  workspaceId,configuration:{systemPrompt:'Edit without unpausing the agent.'}
 })});
 assert.equal(editPausedAgent.response.status,200);
 assert.equal(editPausedAgent.body.agent.status,'paused');
});

test('project and agent APIs reject malformed identifiers and oversized instructions',async(t)=>{
 const app=express();app.use(express.json());
 app.use('/api/v1/projects',createProjectRouter({databaseContext}));
 app.use('/api/v1/agents',createAgentRouter({databaseContext}));
 const server=app.listen(0);t.after(()=>new Promise((resolve)=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const headers={cookie:'key_session='+encodeURIComponent(userId+'.'+secret),'content-type':'application/json'};
 const badProject=await fetch(base+'/api/v1/projects',{method:'POST',headers,body:JSON.stringify({workspaceId:'not-a-uuid',name:'Bad'})});
 assert.equal(badProject.status,400);
 const oversizedAgent=await fetch(base+'/api/v1/agents',{method:'POST',headers,body:JSON.stringify({workspaceId,name:'Too Large',configuration:{systemPrompt:'x'.repeat(12001)}})});
 assert.equal(oversizedAgent.status,400);
 const crossWorkspace=await fetch(base+'/api/v1/agents?workspaceId='+randomUUID(),{headers});
 assert.equal(crossWorkspace.status,403);
});
