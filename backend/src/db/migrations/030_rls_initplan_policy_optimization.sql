-- Keep request context lookups init-plan eligible in RLS predicates.
-- The scalar SELECT evaluates current_setting once per statement instead of
-- re-evaluating it for every candidate row.

ALTER POLICY provider_usage_events_app_read ON public.provider_usage_events
USING (
 workspace_id = NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=provider_usage_events.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY provider_usage_events_worker_read ON public.provider_usage_events
USING (
 workspace_id = NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=provider_usage_events.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY provider_usage_events_worker_insert ON public.provider_usage_events
WITH CHECK (
 workspace_id = NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=provider_usage_events.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY provider_usage_events_worker_update ON public.provider_usage_events
USING (
 workspace_id = NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=provider_usage_events.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
)
WITH CHECK (
 workspace_id = NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=provider_usage_events.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY max_subscriptions_self_access ON public.max_subscriptions
USING (user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid)
WITH CHECK (user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid);

ALTER POLICY max_subscriptions_worker_read ON public.max_subscriptions
USING (user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid);

ALTER POLICY max_monitoring_jobs_member_access ON public.max_monitoring_jobs
USING (
 workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=max_monitoring_jobs.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
)
WITH CHECK (
 workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=max_monitoring_jobs.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY projects_worker_read ON public.projects
USING (
 workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=projects.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY agents_worker_read ON public.agents
USING (
 workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=agents.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY memberships_select_app_runtime ON public.workspace_memberships
USING (
 user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
 OR workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
);

ALTER POLICY memberships_select_worker_self ON public.workspace_memberships
USING (
 user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
 AND workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND status='active'
);

ALTER POLICY worker_project_memory_select ON public.memory_items
USING (
 scope='project'
 AND workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=memory_items.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

ALTER POLICY worker_project_memory_insert ON public.memory_items
WITH CHECK (
 scope='project'
 AND source_type='agent_handoff'
 AND owner_user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
 AND workspace_id=NULLIF((SELECT current_setting('key.workspace_id',true)), '')::uuid
 AND EXISTS (
  SELECT 1 FROM public.workspace_memberships m
  WHERE m.workspace_id=memory_items.workspace_id
    AND m.user_id=NULLIF((SELECT current_setting('key.user_id',true)), '')::uuid
    AND m.status='active'
 )
);

INSERT INTO public.schema_migrations(version)
VALUES ('030_rls_initplan_policy_optimization.sql')
ON CONFLICT(version) DO NOTHING;
