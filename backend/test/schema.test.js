import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../src/db/migrations/001_initial_schema.sql', import.meta.url);

test('initial schema defines tenant-scoped core resources', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  const tables = ['users','workspaces','workspace_memberships','sessions','provider_connections','projects','agents','runs','run_tasks','run_task_dependencies','run_events','memory_items','audit_logs'];
  for (const table of tables) {
    assert.ok(sql.includes('CREATE TABLE ' + table + ' ('), 'missing ' + table + ' table');
  }
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /runs_workspace_idempotency_unique/);
  assert.match(sql, /wrapped_data_key/);
  assert.match(sql, /token_hash bytea NOT NULL UNIQUE/);
});

test('provider credentials are represented by envelope-encryption fields', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /secret_ciphertext bytea NOT NULL/);
  assert.match(sql, /secret_nonce bytea NOT NULL/);
  assert.match(sql, /wrapped_data_key bytea NOT NULL/);
  assert.doesNotMatch(sql, /api_key\\s+text/i);
});
