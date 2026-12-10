ALTER TABLE run_tasks ADD COLUMN IF NOT EXISTS lease_until timestamptz;
CREATE INDEX IF NOT EXISTS run_tasks_expired_lease_idx
  ON run_tasks (lease_until)
  WHERE status='running' AND lease_until IS NOT NULL;

GRANT SELECT ON provider_connections TO key_worker;
GRANT USAGE ON SEQUENCE run_events_id_seq TO key_worker;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='key_app_runtime') THEN
    GRANT INSERT ON run_queue TO key_app_runtime;
  END IF;
END $$;
