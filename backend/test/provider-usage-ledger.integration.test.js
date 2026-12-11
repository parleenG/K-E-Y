import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createProviderUsageLedger } from '../src/workers/provider-usage-ledger.js';
import { createTaskWorker } from '../src/workers/task-worker.js';

const { Pool } = pg;

test('provider usage events are tenant-scoped and writable only by the worker role', { skip: !process.env.DATABASE_URL }, async () => {
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const otherUserId = randomUUID();
  const otherWorkspaceId = randomUUID();
  const runId = randomUUID();
  const taskId = randomUUID();
  const providerConnectionId = randomUUID();
  const email = 'usage-' + userId + '@key-ci.invalid';
  const otherEmail = 'usage-other-' + otherUserId + '@key-ci.invalid';
  let client;

  async function withRole(role, operation) {
    client = client || await admin.connect();
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE ' + role);
      await client.query("SELECT set_config('key.user_id',$1,true),set_config('key.workspace_id',$2,true)", [userId, workspaceId]);
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  }

  const databaseContext = {
    withWorkspaceTransaction(_userId, _workspaceId, operation) {
      return withRole('key_worker', operation);
    }
  };

  try {
    await admin.query(
      'INSERT INTO users (id,email,display_name,age_attested_at,age_policy_version) VALUES ($1,$2,$3,now(),$4),($5,$6,$7,now(),$4)',
      [userId,email,'Usage Test','18-plus-v1',otherUserId,otherEmail,'Other Usage Test']
    );
    await admin.query(
      'INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',
      [workspaceId,'Usage Workspace','usage-'+userId,userId,otherWorkspaceId,'Other Usage Workspace','usage-other-'+otherUserId,otherUserId]
    );
    await admin.query(
      "INSERT INTO workspace_memberships (workspace_id,user_id,role,status) VALUES ($1,$2,'owner','active'),($3,$4,'owner','active')",
      [workspaceId,userId,otherWorkspaceId,otherUserId]
    );
    await admin.query(
      "INSERT INTO provider_connections (id,workspace_id,owner_user_id,provider,display_name,status,base_url) VALUES ($1,$2,$3,'openai','Usage Test Provider','needs_reconnect','https://api.openai.com/v1')",
      [providerConnectionId,workspaceId,userId]
    );
    await admin.query(
      'INSERT INTO runs (id,workspace_id,created_by,objective) VALUES ($1,$2,$3,$4)',
      [runId,workspaceId,userId,'Usage ledger RLS test']
    );
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,assigned_provider_connection_id) VALUES ($1,$2,$3,'usage-task','Usage ledger test task',$4)",
      [taskId,workspaceId,runId,providerConnectionId]
    );

    const ledger = createProviderUsageLedger({ databaseContext });
    const identity = {
      userId,workspaceId,runId,taskId,attemptNumber:1,routeIndex:0,
      providerConnectionId,provider:'openai',modelId:'gpt-test'
    };
    const event = await ledger.beginAttempt(identity);
    assert.equal(event.outcome,'started');
    assert.equal(await ledger.finishAttempt({
      userId,workspaceId,eventId:event.id,outcome:'succeeded',
      usage:{inputTokens:0,outputTokens:0,cachedInputTokens:null,cacheCreationInputTokens:null,reasoningOutputTokens:null,providerTotalTokens:0},
      httpStatus:200,latencyMs:25
    }),true);

    const staleTaskId = randomUUID();
    const staleLeaseToken = randomUUID();
    await admin.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,status,assigned_provider_connection_id,attempt_count,max_attempts,lease_until,lease_token) VALUES ($1,$2,$3,'stale-usage-task','Interrupted provider call','running',$4,1,2,now()-interval '1 minute',$5)",
      [staleTaskId,workspaceId,runId,providerConnectionId,staleLeaseToken]
    );
    const staleEvent = await ledger.beginAttempt({
      userId,workspaceId,runId,taskId:staleTaskId,attemptNumber:1,routeIndex:0,
      providerConnectionId,provider:'openai',modelId:'gpt-test'
    });
    const worker = createTaskWorker({
      databaseContext,
      executeTask: async ({ task }) => {
        assert.equal(task.attempt,2);
        return { text:'Recovered attempt completed.' };
      },
      findCandidates: async () => [{ userId,workspaceId,runId }],
      releaseCandidate: async () => {},
      pollIntervalMs:1
    });
    assert.equal(await worker.runOnce(),1);
    const staleStatus = await withRole('key_worker', async (db) => {
      const result = await db.query('SELECT outcome,error_code FROM provider_usage_events WHERE workspace_id=$1 AND id=$2',[workspaceId,staleEvent.id]);
      return result.rows[0];
    });
    assert.equal(staleStatus.outcome,'unknown');
    assert.equal(staleStatus.error_code,'WORKER_LEASE_EXPIRED');

    const visible = await withRole('key_app_runtime', async (db) => {
      const own = await db.query('SELECT id,input_tokens,output_tokens,usage_status FROM provider_usage_events WHERE workspace_id=$1 AND id=$2',[workspaceId,event.id]);
      const foreign = await db.query('SELECT id FROM provider_usage_events WHERE workspace_id=$1',[otherWorkspaceId]);
      return { own: own.rows, foreign: foreign.rows };
    });
    assert.equal(visible.own.length,1);
    assert.equal(visible.own[0].usage_status,'reported');
    assert.equal(Number(visible.own[0].input_tokens),0);
    assert.equal(visible.foreign.length,0);

    await assert.rejects(
      () => withRole('key_app_runtime', (db) => db.query(
        "INSERT INTO provider_usage_events (workspace_id,run_id,task_id,attempt_number,route_index,provider_connection_id,provider,model_id) VALUES ($1,$2,$3,2,0,$4,'openai','gpt-test')",
        [workspaceId,runId,taskId,providerConnectionId]
      )),
      (error) => error.code === '42501'
    );
  } finally {
    await admin.query('DELETE FROM runs WHERE workspace_id=ANY($1::uuid[])', [[workspaceId,otherWorkspaceId]]).catch(() => {});
    if (client) client.release();
    await admin.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])', [[workspaceId,otherWorkspaceId]]);
    await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[userId,otherUserId]]);
    await admin.end();
  }
});
