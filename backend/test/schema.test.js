import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../src/db/migrations/001_initial_schema.sql', import.meta.url);
const buildPermissionsUrl = new URL('../src/db/migrations/015_build_artifact_runtime_permissions.sql', import.meta.url);
const usageLedgerUrl = new URL('../src/db/migrations/020_provider_usage_ledger.sql', import.meta.url);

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
  assert.doesNotMatch(sql, /api_key\s+text/i);
});

test('restricted runtime role has only the My Builds permissions required by the API', async () => {
  const sql = await readFile(buildPermissionsUrl, 'utf8');
  assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE ON public.build_artifacts TO key_app_runtime;'));
  assert.ok(sql.includes('GRANT SELECT, INSERT ON public.build_artifact_versions TO key_app_runtime;'));
  assert.doesNotMatch(sql, /GRANT ALL|GRANT .* ON ALL TABLES/i);
});

test('provider usage ledger stores allowlisted usage only and isolates access by tenant', async () => {
  const sql = await readFile(usageLedgerUrl, 'utf8');
  assert.match(sql, /CREATE TABLE public\.provider_usage_events/);
  assert.match(sql, /UNIQUE \(workspace_id, task_id, attempt_number, route_index\)/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /FOR SELECT TO key_app_runtime/);
  assert.match(sql, /FOR INSERT TO key_worker/);
  assert.match(sql, /FOR UPDATE TO key_worker/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.provider_usage_events TO key_app_runtime/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.provider_usage_events TO key_worker/);
  assert.doesNotMatch(sql, /prompt text|output text|api_key|secret_ciphertext|response_body/i);
});

const pricingMigrationUrl = new URL('../src/db/migrations/021_versioned_provider_pricing.sql', import.meta.url);
test('versioned pricing catalogue preserves immutable rate metadata and nullable estimates', async () => {
  const sql = await readFile(pricingMigrationUrl, 'utf8');
  assert.match(sql, /CREATE TABLE public\.provider_model_pricing/);
  assert.match(sql, /effective_from timestamptz NOT NULL/);
  assert.match(sql, /source_url text NOT NULL/);
  assert.match(sql, /verified_at timestamptz NOT NULL/);
  assert.match(sql, /catalogue_version text NOT NULL/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.provider_model_pricing TO key_app_runtime,key_worker/);
  assert.match(sql, /estimated_cost numeric/);
  assert.match(sql, /pricing_status='unavailable'.*estimated_cost IS NULL/s);
});

const tieredPricingMigrationUrl = new URL('../src/db/migrations/022_tiered_provider_pricing.sql', import.meta.url);
test('tiered pricing catalogue enforces token bands and records verified Gemini rates', async () => {
  const sql = await readFile(tieredPricingMigrationUrl, 'utf8');
  assert.match(sql, /input_tokens_min bigint NOT NULL/);
  assert.match(sql, /input_tokens_max bigint/);
  assert.match(sql, /reasoning_output_included_in_output boolean/);
  assert.match(sql, /cached_input_must_be_zero boolean/);
  assert.match(sql, /reasoning_output_additive boolean/);
  assert.match(sql, /provider_total_must_equal_usage boolean/);
  assert.match(sql, /provider_model_pricing_version_tier_unique/);
  assert.match(sql, /'gemini','gemini-2\.5-pro',1\.25,10\.00/);
  assert.match(sql, /'gemini','gemini-2\.5-pro',2\.50,15\.00/);
  assert.doesNotMatch(sql, /'gemini','gemini-2\.5-flash-lite'/);
  assert.match(sql, /ON CONFLICT \(provider,model_id,effective_from,input_tokens_min\) DO NOTHING/);
});

const projectHandoffMigrationUrl = new URL('../src/db/migrations/028_project_agent_handoff_memory.sql', import.meta.url);
test('project handoff memory is workspace-scoped and available only to the worker role', async () => {
  const sql = await readFile(projectHandoffMigrationUrl, 'utf8');
  assert.match(sql, /GRANT SELECT, INSERT ON public\\.memory_items TO key_worker/);
  assert.match(sql, /CREATE POLICY worker_project_memory_select ON public\\.memory_items/);
  assert.match(sql, /CREATE POLICY worker_project_memory_insert ON public\\.memory_items/);
  assert.match(sql, /scope='project'/);
  assert.match(sql, /source_type='agent_handoff'/);
  assert.match(sql, /workspace_memberships/);
  assert.match(sql, /status='active'/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS memory_items_project_fts_idx/);
  assert.doesNotMatch(sql, /GRANT ALL|BYPASSRLS|DISABLE ROW LEVEL SECURITY/i);
});

const maxIndexMigrationUrl = new URL('../src/db/migrations/023_max_workspace_index.sql', import.meta.url);
test('MAX workspace index stores only tenant-scoped metadata with restricted runtime access', async () => {
  const sql = await readFile(maxIndexMigrationUrl, 'utf8');
  assert.ok(sql.includes('CREATE TABLE public.max_workspace_indexes'));
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE ON TABLE public.max_workspace_indexes TO key_app_runtime;'));
  assert.match(sql, /workspace_memberships/);
  assert.ok(sql.includes('PRIMARY KEY (workspace_id, indexed_by)'));
  assert.equal((sql.match(/indexed_by = NULLIF/g) || []).length, 2);
  assert.doesNotMatch(sql, /prompt text|instructions text|chat_content|secret_ciphertext|api_key|source_files/i);
});
