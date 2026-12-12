-- The MAX monitoring worker indexes run and task metadata inside a member-scoped
-- workspace transaction. The original worker role intentionally had no read grant
-- on these execution tables, so scheduled scans failed before indexing could finish.
-- Existing workspace_member_access RLS policies remain the row-level boundary.
GRANT SELECT ON TABLE public.workspace_memberships, public.runs, public.run_tasks TO key_worker;
