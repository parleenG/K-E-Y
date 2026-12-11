import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const schema=await readFile(new URL('../src/db/migrations/001_initial_schema.sql',import.meta.url),'utf8');
const projects=await readFile(new URL('../src/routes/projects.js',import.meta.url),'utf8');
const agents=await readFile(new URL('../src/routes/agents.js',import.meta.url),'utf8');
const memory=await readFile(new URL('../src/routes/memory.js',import.meta.url),'utf8');
const server=await readFile(new URL('../src/server.js',import.meta.url),'utf8');

test('project persistence reuses the existing tenant-scoped schema',()=>{
 for(const fragment of ['CREATE TABLE projects (','FOREIGN KEY (workspace_id,created_by)','ENABLE ROW LEVEL SECURITY','FORCE ROW LEVEL SECURITY'])assert.ok(schema.includes(fragment),'missing existing project schema contract: '+fragment);
 for(const fragment of ['createAuthMiddleware','withWorkspaceTransaction',"router.get('/')","router.post('/')","router.patch('/:id')",'PROJECT_NOT_FOUND','PROJECT_MANAGE_FORBIDDEN'])assert.ok(projects.includes(fragment),'missing project API contract: '+fragment);
 assert.doesNotMatch(projects,/router\.delete\(/,'project API must not expose destructive deletion while runs reference projects');
});

test('agent profiles persist configuration and capabilities without storing provider secrets',()=>{
 for(const fragment of ['CREATE TABLE agents (','capability_tags text[]','configuration jsonb','FOREIGN KEY (workspace_id,provider_connection_id)','ENABLE ROW LEVEL SECURITY','FORCE ROW LEVEL SECURITY'])assert.ok(schema.includes(fragment),'missing existing agent schema contract: '+fragment);
 for(const fragment of ['createAuthMiddleware','withWorkspaceTransaction',"router.get('/')","router.post('/')","router.patch('/:id')",'systemPrompt','preferredProviderId','preferredModelId','PROVIDER_NOT_CONNECTED','project_id IS NULL'])assert.ok(agents.includes(fragment),'missing agent API contract: '+fragment);
 assert.doesNotMatch(agents,/apiKey|secret_ciphertext|secret_nonce/i,'agent profile API must never accept or return provider credentials');
});

test('memory persistence reuses the existing project-scoped memory table',()=>{
 for(const fragment of ['CREATE TABLE memory_items (','scope text NOT NULL','content text NOT NULL','metadata jsonb NOT NULL','ENABLE ROW LEVEL SECURITY','FORCE ROW LEVEL SECURITY'])assert.ok(schema.includes(fragment),'missing existing memory schema contract: '+fragment);
 for(const fragment of ['createAuthMiddleware','withWorkspaceTransaction',"router.get('/')","router.post('/')","router.patch('/:id')","router.delete('/:id')",'owner_user_id=$3','PROJECT_NOT_FOUND','MEMORY_EDIT_FORBIDDEN'])assert.ok(memory.includes(fragment),'missing memory API contract: '+fragment);
});

test('persistent project, agent and memory APIs are mounted under the authenticated v1 API',()=>{
 assert.match(server,/app\.use\('\/api\/v1\/projects',createProjectRouter/);
 assert.match(server,/app\.use\('\/api\/v1\/agents',createAgentRouter/);
 assert.match(server,/app\.use\('\/api\/v1\/memory',createMemoryRouter/);
});
