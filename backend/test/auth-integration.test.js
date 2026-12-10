import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import { createDatabaseContext } from '../src/db/pool.js';
import { createAuthRouter } from '../src/routes/auth.js';
const {Pool}=pg;
test('registration, login, session lookup and logout work with restricted PostgreSQL role',{skip:!process.env.DATABASE_URL},async()=>{
 const admin=new Pool({connectionString:process.env.DATABASE_URL});
 const role='key_auth_ci_runtime',password='ci-auth-runtime-password';
 let runtime,server;
 const userEmail='auth-'+randomUUID()+'@key-ci.invalid';
 try {
  await admin.query("DO $$ BEGIN CREATE ROLE key_auth_ci_runtime LOGIN PASSWORD 'ci-auth-runtime-password' NOSUPERUSER NOBYPASSRLS; EXCEPTION WHEN duplicate_object THEN ALTER ROLE key_auth_ci_runtime WITH LOGIN PASSWORD 'ci-auth-runtime-password' NOSUPERUSER NOBYPASSRLS; END $$");
  const dbName=new URL(process.env.DATABASE_URL).pathname.slice(1).replaceAll('"','""');
  await admin.query('GRANT CONNECT ON DATABASE "'+dbName+'" TO '+role);
  await admin.query('GRANT USAGE ON SCHEMA public TO '+role);
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO '+role);
  await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO '+role);
  await admin.query('GRANT EXECUTE ON FUNCTION key_auth_lookup_user(text) TO '+role);
  const runtimeUrl=new URL(process.env.DATABASE_URL);runtimeUrl.username=role;runtimeUrl.password=password;
  runtime=new Pool({connectionString:runtimeUrl.toString(),max:3});
  const databaseContext=createDatabaseContext(runtime);
  const app=express();app.use(express.json());
  app.use('/api/v1/auth',createAuthRouter({databaseContext,webOrigin:'http://localhost:5173'}));
  app.use((error,_req,res,_next)=>res.status(error.code==='23505'?409:error.status||500).json({error:{code:error.code||'ERROR'}}));
  server=app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/auth';
  const origin={origin:'http://localhost:5173','content-type':'application/json'};
  const registration=await fetch(base+'/register',{method:'POST',headers:origin,body:JSON.stringify({email:userEmail,displayName:'CI Account',password:'correct-horse-battery-123',dateOfBirth:'1990-01-01'})});
  assert.equal(registration.status,201);
  const created=await registration.json();assert.equal(created.user.email,userEmail);assert.equal(created.user.emailVerified,false);assert.equal(created.user.ageVerified18Plus,true);
  const setCookie=registration.headers.get('set-cookie');assert.ok(setCookie?.includes('HttpOnly'));assert.ok(setCookie?.includes('SameSite=Lax'));
  const cookie=setCookie.split(';')[0];
  const terms=await fetch(base.replace('/auth','/account')+'/consents',{method:'POST',headers:{...origin,cookie},body:JSON.stringify({documentType:'terms_and_privacy_bundle',granted:true,lawfulBasis:'contract'})});
  assert.equal(terms.status,201);
  const marketing=await fetch(base.replace('/auth','/account')+'/consents',{method:'POST',headers:{...origin,cookie},body:JSON.stringify({documentType:'marketing_communications',granted:false,lawfulBasis:'consent'})});
  assert.equal(marketing.status,201);
  const me=await fetch(base+'/me',{headers:{cookie}});assert.equal(me.status,200);assert.equal((await me.json()).user.id,created.user.id);
  const underage=await fetch(base+'/register',{method:'POST',headers:origin,body:JSON.stringify({email:'minor-'+randomUUID()+'@key-ci.invalid',displayName:'Test Minor',password:'correct-horse-battery-123',dateOfBirth:'2010-01-01'})});
  assert.equal(underage.status,403);
  const underageBody=await underage.json();assert.equal(underageBody.error.code,'AGE_GATE');
  const bad=await fetch(base+'/login',{method:'POST',headers:origin,body:JSON.stringify({email:userEmail,password:'incorrect-password-000'})});assert.equal(bad.status,401);
  const login=await fetch(base+'/login',{method:'POST',headers:origin,body:JSON.stringify({email:userEmail,password:'correct-horse-battery-123'})});assert.equal(login.status,200);
  const loginCookie=login.headers.get('set-cookie').split(';')[0];
  const logout=await fetch(base+'/logout',{method:'POST',headers:{...origin,cookie:loginCookie}});assert.equal(logout.status,204);
  const after=await fetch(base+'/me',{headers:{cookie:loginCookie}});assert.equal(after.status,401);
  const badOrigin=await fetch(base+'/login',{method:'POST',headers:{...origin,origin:'https://attacker.invalid'},body:JSON.stringify({email:userEmail,password:'correct-horse-battery-123'})});assert.equal(badOrigin.status,403);
 } finally {
  if(server) await new Promise(resolve=>server.close(resolve));
  if(runtime) await runtime.end();
  const found=await admin.query('SELECT id FROM users WHERE email=$1',[userEmail]);
  if(found.rowCount){await admin.query('DELETE FROM workspaces WHERE owner_user_id=$1',[found.rows[0].id]);await admin.query('DELETE FROM users WHERE id=$1',[found.rows[0].id]);}
  await admin.end();
 }
});
