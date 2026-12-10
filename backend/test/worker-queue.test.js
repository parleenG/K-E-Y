import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createDatabaseContext} from '../src/db/pool.js';

const {Pool}=pg;

test('worker role can lease a queue row once and access only the verified workspace transaction', {
  skip:!process.env.DATABASE_URL
},async()=>{
  const admin=new Pool({connectionString:process.env.DATABASE_URL});
  const userId=randomUUID(),otherUserId=randomUUID(),workspaceId=randomUUID(),otherWorkspaceId=randomUUID(),runId=randomUUID(),taskId=randomUUID();
  const email=userId+'@worker-ci.invalid',otherEmail=otherUserId+'@worker-ci.invalid';
  let workerPool;
  try {
    try {
      await admin.query("CREATE ROLE key_worker_login LOGIN PASSWORD 'ci-only-worker-password' NOSUPERUSER NOBYPASSRLS");
    } catch(error) {
      if(error.code!=='42710') throw error;
      await admin.query("ALTER ROLE key_worker_login WITH LOGIN PASSWORD 'ci-only-worker-password' NOSUPERUSER NOBYPASSRLS");
    }
    const databaseName=new URL(process.env.DATABASE_URL).pathname.slice(1);
    await admin.query('GRANT CONNECT ON DATABASE "'+databaseName.replaceAll('"','""')+'" TO key_worker_login');
    await admin.query('GRANT USAGE ON SCHEMA public TO key_worker_login');
    await admin.query('GRANT key_worker TO key_worker_login');
    await admin.query('INSERT INTO users (id,email,display_name) VALUES ($1,$2,$3),($4,$5,$6)',[userId,email,'Worker test',otherUserId,otherEmail,'Other user']);
    await admin.query('INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',[workspaceId,'Worker workspace','worker-'+userId.slice(0,8),userId,otherWorkspaceId,'Other workspace','other-'+otherUserId.slice(0,8),otherUserId]);
    await admin.query('INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,$3),($4,$5,$6)',[workspaceId,userId,'owner',otherWorkspaceId,otherUserId,'owner']);
    await admin.query("INSERT INTO runs (id,workspace_id,created_by,objective,status) VALUES ($1,$2,$3,$4,'queued')",[runId,workspaceId,userId,'Worker queue test']);
    await admin.query("INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status) VALUES ($1,$2,$3,$4,$5,'ready')",[taskId,workspaceId,runId,'first','First task']);
    await admin.query('INSERT INTO run_queue (workspace_id,run_id,user_id) VALUES ($1,$2,$3)',[workspaceId,runId,userId]);

    const workerUrl=new URL(process.env.DATABASE_URL);
    workerUrl.username='key_worker_login';
    workerUrl.password='ci-only-worker-password';
    workerPool=new Pool({connectionString:workerUrl.toString(),max:2});
    const rolePool={async connect(){const client=await workerPool.connect();try{await client.query('SET ROLE key_worker');return client;}catch(error){client.release();throw error;}}};
    const first=await rolePool.connect(),second=await rolePool.connect();
    try {
      await first.query('BEGIN');
      await second.query('BEGIN');
      const query="SELECT run_id FROM run_queue WHERE workspace_id=$1 AND run_id=$2 AND available_at<=now() AND (lease_until IS NULL OR lease_until<=now()) ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED";
      const a=await first.query(query,[workspaceId,runId]);
      const b=await second.query(query,[workspaceId,runId]);
      assert.equal(a.rowCount,1);
      assert.equal(b.rowCount,0);
      await first.query("UPDATE run_queue SET lease_until=now()+interval '2 minutes',leased_by='ci-worker' WHERE workspace_id=$1 AND run_id=$2",[workspaceId,runId]);
      await first.query('COMMIT');
      await second.query('COMMIT');
    } finally {
      try{await first.query('ROLLBACK');}catch{}
      try{await second.query('ROLLBACK');}catch{}
      first.release();second.release();
    }
    const database=createDatabaseContext(rolePool);
    const visible=await database.withWorkspaceTransaction(userId,workspaceId,async db=>{
      const result=await db.query('SELECT id FROM run_tasks WHERE workspace_id=$1 AND run_id=$2',[workspaceId,runId]);
      return result.rowCount;
    });
    assert.equal(visible,1);
    await assert.rejects(
      database.withWorkspaceTransaction(userId,otherWorkspaceId,async()=> 'cross-tenant access must fail'),
      {code:'WORKSPACE_ACCESS_DENIED'}
    );
  } finally {
    if(workerPool) await workerPool.end();
    await admin.query('DELETE FROM runs WHERE workspace_id=$1 AND id=$2',[workspaceId,runId]);
    await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[workspaceId,otherWorkspaceId]]);
    await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);
    await admin.end();
  }
});
