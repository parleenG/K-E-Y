DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='key_worker') THEN
    CREATE ROLE key_worker NOLOGIN;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS run_queue (
  workspace_id uuid NOT NULL,
  run_id uuid NOT NULL,
  user_id uuid NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  leased_by text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,run_id),
  FOREIGN KEY (workspace_id,run_id) REFERENCES runs(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,user_id) REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS run_queue_available_idx ON run_queue (available_at,lease_until,created_at);
INSERT INTO run_queue (workspace_id,run_id,user_id)
  SELECT workspace_id,id,created_by FROM runs WHERE status IN ('queued','running')
  ON CONFLICT (workspace_id,run_id) DO NOTHING;
ALTER TABLE run_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE run_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY run_queue_workspace_access ON run_queue
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM workspace_memberships m
      WHERE m.workspace_id=run_queue.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM workspace_memberships m
      WHERE m.workspace_id=run_queue.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );
CREATE POLICY run_queue_worker_access ON run_queue
  FOR ALL TO key_worker USING (true) WITH CHECK (true);

GRANT SELECT,UPDATE,DELETE ON run_queue TO key_worker;
GRANT SELECT ON workspace_memberships,run_task_dependencies TO key_worker;
GRANT SELECT,UPDATE ON runs,run_tasks TO key_worker;
GRANT INSERT ON run_events TO key_worker;
