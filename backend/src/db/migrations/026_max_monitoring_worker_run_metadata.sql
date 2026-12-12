-- The MAX monitoring worker indexes run and task metadata inside a member-scoped
-- workspace transaction. Keep the worker's database access read-only and ensure
-- its membership lookup can reveal only the authenticated worker context.
GRANT SELECT ON TABLE public.workspace_memberships, public.runs, public.run_tasks TO key_worker;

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
