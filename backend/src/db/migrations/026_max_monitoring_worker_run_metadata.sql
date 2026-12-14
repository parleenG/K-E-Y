-- The MAX monitoring worker indexes run and task metadata inside a member-scoped
-- workspace transaction. Keep workspace metadata access read-only; queue writes
-- are limited to operational columns. Membership lookup reveals only the worker context.
GRANT SELECT ON TABLE public.workspace_memberships, public.runs, public.run_tasks TO key_worker;

REVOKE SELECT, UPDATE ON TABLE public.max_monitoring_jobs FROM key_worker;
GRANT SELECT (id,user_id,workspace_id,enabled,interval_seconds,next_run_at,lease_until,lease_token,attempt_count,created_at)
  ON TABLE public.max_monitoring_jobs TO key_worker;
GRANT UPDATE (enabled,next_run_at,lease_until,leased_by,lease_token,attempt_count,last_scanned_at,last_findings,last_error_code,updated_at)
  ON TABLE public.max_monitoring_jobs TO key_worker;


-- Migration 003 originally made this membership policy available to PUBLIC.
-- Preserve the API runtime's workspace-scoped membership listing, but narrow the
-- worker to its own active membership in the exact transaction workspace.
DROP POLICY IF EXISTS memberships_select_scoped ON public.workspace_memberships;

CREATE POLICY memberships_select_app_runtime
  ON public.workspace_memberships
  FOR SELECT TO key_app_runtime
  USING (
    user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
    OR workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
  );

CREATE POLICY memberships_select_worker_self
  ON public.workspace_memberships
  FOR SELECT TO key_worker
  USING (
    user_id = NULLIF(current_setting('key.user_id',true),'')::uuid
    AND workspace_id = NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND status = 'active'
  );
