-- Scheduled MAX monitoring jobs. The worker may enumerate only queue metadata;
-- workspace data remains protected by member-scoped RLS and the worker's GUC context.
CREATE TABLE public.max_monitoring_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  interval_seconds integer NOT NULL DEFAULT 21600 CHECK (interval_seconds BETWEEN 3600 AND 86400),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  leased_by text,
  lease_token uuid,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_scanned_at timestamptz,
  last_findings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(last_findings) = 'object'),
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,user_id),
  FOREIGN KEY (workspace_id,user_id)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE CASCADE
);

CREATE INDEX max_monitoring_jobs_due_idx
  ON public.max_monitoring_jobs (next_run_at,lease_until,created_at)
  WHERE enabled = true;

ALTER TABLE public.max_monitoring_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.max_monitoring_jobs FORCE ROW LEVEL SECURITY;

CREATE POLICY max_monitoring_jobs_member_access
  ON public.max_monitoring_jobs
  FOR ALL TO key_app_runtime
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = max_monitoring_jobs.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = max_monitoring_jobs.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status = 'active'
    )
  );

-- The worker's cross-workspace access is restricted to this queue table only.
-- It must establish user/workspace context before reading any workspace data.
CREATE POLICY max_monitoring_jobs_worker_queue
  ON public.max_monitoring_jobs
  FOR ALL TO key_worker
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON TABLE public.max_monitoring_jobs FROM PUBLIC;
DO $roles$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.max_monitoring_jobs FROM %I',role_name);
    END IF;
  END LOOP;
END
$roles$;

GRANT SELECT,INSERT,UPDATE ON TABLE public.max_monitoring_jobs TO key_app_runtime;
GRANT SELECT,UPDATE ON TABLE public.max_monitoring_jobs TO key_worker;

-- Allow the worker to validate the account-level MAX entitlement in a user-scoped transaction.
CREATE POLICY max_subscriptions_worker_read
  ON public.max_subscriptions
  FOR SELECT TO key_worker
  USING (user_id = NULLIF(current_setting('key.user_id',true),'')::uuid);
GRANT SELECT ON TABLE public.max_subscriptions TO key_worker;

-- Read-only access to the metadata sources included in MAX's existing index.
CREATE POLICY projects_worker_read
  ON public.projects
  FOR SELECT TO key_worker
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = projects.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status = 'active'
    )
  );

CREATE POLICY agents_worker_read
  ON public.agents
  FOR SELECT TO key_worker
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = agents.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status = 'active'
    )
  );

GRANT SELECT ON TABLE public.projects,public.agents,public.build_artifacts,public.chat_sessions,public.run_events TO key_worker;
GRANT SELECT,INSERT,UPDATE ON TABLE public.max_workspace_indexes TO key_worker;
