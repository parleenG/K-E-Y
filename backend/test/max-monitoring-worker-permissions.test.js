import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/026_max_monitoring_worker_run_metadata.sql', import.meta.url), 'utf8');
const membershipBase = await readFile(new URL('../src/db/migrations/003_membership_policy_hardening.sql', import.meta.url), 'utf8');

test('MAX monitoring worker receives only read grants for indexed run metadata', () => {
  assert.match(migration, /GRANT SELECT ON TABLE public\\.workspace_memberships, public\\.runs, public\\.run_tasks TO key_worker;/);
  assert.doesNotMatch(migration, /GRANT (?:INSERT|UPDATE|DELETE|ALL)/i);
});

test('worker membership lookup is restricted to its own active workspace membership', () => {
  assert.match(migration, /DROP POLICY IF EXISTS memberships_select_scoped/);
  assert.match(migration, /CREATE POLICY memberships_select_app_runtime[\\s\\S]*?TO key_app_runtime/);
  assert.match(migration, /CREATE POLICY memberships_select_worker_self[\\s\\S]*?TO key_worker/);
  const workerPolicy = migration.split('CREATE POLICY memberships_select_worker_self')[1] || '';
  assert.match(workerPolicy, /user_id = NULLIF\\(current_setting\\('key\\.user_id'/);
  assert.match(workerPolicy, /workspace_id = NULLIF\\(current_setting\\('key\\.workspace_id'/);
  assert.match(workerPolicy, /status = 'active'/);
  assert.match(membershipBase, /memberships_select_scoped/);
});

test('worker membership policy does not grant access to other workspace members', () => {
  const workerPolicy = migration.split('CREATE POLICY memberships_select_worker_self')[1] || '';
  assert.doesNotMatch(workerPolicy, /OR workspace_id/);
  assert.doesNotMatch(workerPolicy, /USING \\(true\\)/);
});
