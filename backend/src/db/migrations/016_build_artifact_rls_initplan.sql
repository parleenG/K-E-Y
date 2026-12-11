-- Evaluate stable workspace/user settings once per statement for artifact RLS.
ALTER POLICY build_artifacts_workspace_access ON public.build_artifacts
 USING (
  workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifacts.workspace_id
      AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)),'')::uuid
      AND m.status='active')
 )
 WITH CHECK (
  workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifacts.workspace_id
      AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)),'')::uuid
      AND m.status='active')
 );

ALTER POLICY build_artifact_versions_workspace_access ON public.build_artifact_versions
 USING (
  workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifact_versions.workspace_id
      AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)),'')::uuid
      AND m.status='active')
 )
 WITH CHECK (
  workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifact_versions.workspace_id
      AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)),'')::uuid
      AND m.status='active')
 );
INSERT INTO public.schema_migrations(version) VALUES ('016_build_artifact_rls_initplan.sql')
ON CONFLICT (version) DO NOTHING;