import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/026_max_monitoring_worker_run_metadata.sql', import.meta.url), 'utf8');
const membershipBase = await readFile(new URL('../src/db/migrations/003_membership_policy_hardening.sql', import.meta.url), 'utf8');

test('MAX monitoring worker receives only read grants for indexed run metadata', () => {
  assert.ok(migration.includes('GRANT SELECT ON TABLE public.workspace_memberships, public.runs, public.run_tasks TO key_worker;'));
  for (const table of ['workspace_memberships','runs','run_tasks']) {
    assert.equal(migration.includes('GRANT UPDATE ON TABLE public.' + table), false);
    assert.equal(migration.includes('GRANT INSERT ON TABLE public.' + table), false);
  }
});

test('worker membership lookup is restricted to its own active workspace membership', () => {
  assert.ok(migration.includes('DROP POLICY IF EXISTS memberships_select_scoped'));
  assert.ok(migration.includes('CREATE POLICY memberships_select_app_runtime'));
  assert.ok(migration.includes('FOR SELECT TO key_app_runtime'));
  assert.ok(migration.includes('CREATE POLICY memberships_select_worker_self'));
  assert.ok(migration.includes('FOR SELECT TO key_worker'));
  const workerPolicy = migration.split('CREATE POLICY memberships_select_worker_self')[1] || '';
  assert.ok(workerPolicy.includes("user_id = NULLIF(current_setting('key.user_id'"));
  assert.ok(workerPolicy.includes("workspace_id = NULLIF(current_setting('key.workspace_id'"));
  assert.ok(workerPolicy.includes("status = 'active'"));
  assert.ok(membershipBase.includes('memberships_select_scoped'));
});

test('worker membership policy does not grant access to other workspace members', () => {
  const workerPolicy = migration.split('CREATE POLICY memberships_select_worker_self')[1] || '';
  assert.equal(workerPolicy.includes('OR workspace_id'), false);
  assert.equal(workerPolicy.includes('USING (true)'), false);
});

test('worker queue access is limited to operational columns, not report or alert contents', () => {
  assert.ok(migration.includes('REVOKE SELECT, UPDATE ON TABLE public.max_monitoring_jobs FROM key_worker;'));
  assert.ok(migration.includes('GRANT SELECT (id,user_id,workspace_id,enabled,interval_seconds,next_run_at,lease_until,lease_token,attempt_count,created_at)'));
  assert.ok(migration.includes('GRANT UPDATE (enabled,next_run_at,lease_until,leased_by,lease_token,attempt_count,last_scanned_at,last_findings,last_error_code,updated_at)'));
  assert.equal(migration.includes('GRANT SELECT ON TABLE public.max_monitoring_jobs TO key_worker;'), false);
  assert.equal(migration.includes('GRANT UPDATE ON TABLE public.max_monitoring_jobs TO key_worker;'), false);
});

