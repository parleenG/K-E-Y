-- Grant the restricted API role only the operations used by the My Builds API.
-- The existing workspace-scoped RLS policies remain the row-level boundary.
GRANT SELECT, INSERT, UPDATE ON public.build_artifacts TO key_app_runtime;
GRANT SELECT, INSERT ON public.build_artifact_versions TO key_app_runtime;
