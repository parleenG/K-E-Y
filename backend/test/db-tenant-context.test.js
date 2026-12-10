import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createDatabaseContext, WorkspaceAccessError } from '../src/db/pool.js';

const { Pool } = pg;

test('workspace transaction context enforces membership and PostgreSQL row-level security', {
  skip: !process.env.DATABASE_URL
}, async (t) => {
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const userA = randomUUID();
  const userB = randomUUID();
  const workspaceA = randomUUID();
  const workspaceB = randomUUID();
  const runtimeRole = 'key_app_runtime';
  const runtimePassword = 'ci-only-runtime-password';
  const emailA = userA + '@key-ci.invalid';
  const emailB = userB + '@key-ci.invalid';

  let runtime;
  try {
    try {
      await admin.query("CREATE ROLE key_app_runtime LOGIN PASSWORD 'ci-only-runtime-password' NOSUPERUSER NOBYPASSRLS");
    } catch (error) {
      if (error.code !== '42710') throw error;
      await admin.query("ALTER ROLE key_app_runtime WITH LOGIN PASSWORD 'ci-only-runtime-password' NOSUPERUSER NOBYPASSRLS");
    }

    const databaseName = new URL(process.env.DATABASE_URL).pathname.slice(1);
    await admin.query('GRANT CONNECT ON DATABASE "' + databaseName.replaceAll('"', '""') + '" TO ' + runtimeRole);
    await admin.query('GRANT USAGE ON SCHEMA public TO ' + runtimeRole);
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ' + runtimeRole);
    await admin.query('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ' + runtimeRole);

    await admin.query(
      'INSERT INTO users (id,email,display_name) VALUES ($1,$2,$3),($4,$5,$6)',
      [userA,emailA,'User A',userB,emailB,'User B']
    );
    await admin.query(
      'INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',
      [workspaceA,'Workspace A','workspace-a-' + userA.slice(0,8),userA,workspaceB,'Workspace B','workspace-b-' + userB.slice(0,8),userB]
    );
    await admin.query(
      'INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,$3),($4,$5,$6)',
      [workspaceA,userA,'owner',workspaceB,userB,'owner']
    );
    await admin.query(
      'INSERT INTO projects (workspace_id,created_by,name) VALUES ($1,$2,$3),($4,$5,$6)',
      [workspaceA,userA,'Project A',workspaceB,userB,'Project B']
    );

    const runtimeUrl = new URL(process.env.DATABASE_URL);
    runtimeUrl.username = runtimeRole;
    runtimeUrl.password = runtimePassword;
    runtime = new Pool({ connectionString: runtimeUrl.toString(), max: 2 });
    const database = createDatabaseContext(runtime);

    const ownProjects = await database.withWorkspaceTransaction(userA, workspaceA, async (client, membership) => {
      assert.equal(membership.role, 'owner');
      const result = await client.query('SELECT name FROM projects ORDER BY name');
      return result.rows.map((row) => row.name);
    });
    assert.deepEqual(ownProjects, ['Project A']);

    await assert.rejects(
      database.withWorkspaceTransaction(userA, workspaceB, async () => 'must not run'),
      WorkspaceAccessError
    );

    const ownUser = await database.withUserTransaction(userA, async (client) => {
      const result = await client.query('SELECT email FROM users');
      return result.rows.map((row) => row.email);
    });
    assert.deepEqual(ownUser, [emailA]);

    const rawClient = await runtime.connect();
    try {
      await rawClient.query('BEGIN');
      await rawClient.query(
        "SELECT set_config('key.user_id',$1,true), set_config('key.workspace_id',$2,true)",
        [userA,workspaceB]
      );
      const hidden = await rawClient.query('SELECT name FROM projects');
      assert.deepEqual(hidden.rows, []);
      await assert.rejects(
        rawClient.query(
          'INSERT INTO projects (workspace_id,created_by,name) VALUES ($1,$2,$3)',
          [workspaceB,userB,'Unauthorized project']
        ),
        (error) => error.code === '42501'
      );
      await rawClient.query('ROLLBACK');
    } finally {
      rawClient.release();
    }
  } finally {
    if (runtime) await runtime.end();
    await admin.query('DELETE FROM projects WHERE workspace_id = ANY($1::uuid[])', [[workspaceA,workspaceB]]);\n    await admin.query('DELETE FROM workspaces WHERE id = ANY($1::uuid[])', [[workspaceA,workspaceB]]);
    await admin.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[userA,userB]]);
    await admin.end();
  }
});
