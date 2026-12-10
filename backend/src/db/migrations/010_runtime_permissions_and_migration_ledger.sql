-- Reconcile KEY's application migration runner with the schema already
-- provisioned through Supabase migrations. The runner checks the filename.
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.schema_migrations (version) VALUES
  ('001_initial_schema.sql'),
  ('002_auth_lookup.sql'),
  ('003_membership_policy_hardening.sql'),
  ('004_age_gate_evidence.sql'),
  ('005_account_consents.sql'),
  ('006_provider_connection_metadata.sql'),
  ('007_task_retry_schedule.sql'),
  ('008_worker_queue.sql'),
  ('009_worker_permissions_and_leases.sql'),
  ('010_runtime_permissions_and_migration_ledger.sql')
ON CONFLICT (version) DO NOTHING;

-- The API connects through this restricted, non-login role.
GRANT USAGE ON SCHEMA public TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE ON users TO key_app_runtime;
GRANT SELECT, INSERT ON workspaces TO key_app_runtime;
GRANT SELECT, INSERT ON workspace_memberships TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE ON sessions TO key_app_runtime;
GRANT INSERT ON account_consents TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON provider_connections TO key_app_runtime;
GRANT SELECT ON projects, agents TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE ON runs, run_tasks TO key_app_runtime;
GRANT SELECT, INSERT ON run_task_dependencies TO key_app_runtime;
GRANT SELECT, INSERT ON run_events TO key_app_runtime;
GRANT INSERT ON audit_logs, run_queue TO key_app_runtime;
GRANT USAGE, SELECT ON SEQUENCE run_events_id_seq, audit_logs_id_seq TO key_app_runtime;
GRANT EXECUTE ON FUNCTION public.key_auth_lookup_user(text) TO key_app_runtime;

-- The worker uses SET ROLE key_worker and needs schema resolution.
GRANT USAGE ON SCHEMA public TO key_worker;
