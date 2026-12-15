-- Follow-up hardening for the usage/pricing and MAX account tables.
-- Keep per-row RLS predicates init-plan eligible and explicitly permit only
-- the restricted application/worker roles to read the global pricing catalogue.

ALTER POLICY provider_usage_events_app_read
  ON public.provider_usage_events
  USING (
    workspace_id = (SELECT NULLIF(current_setting('key.workspace_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid)
        AND m.status = 'active'
    )
  );

ALTER POLICY provider_usage_events_worker_read
  ON public.provider_usage_events
  USING (
    workspace_id = (SELECT NULLIF(current_setting('key.workspace_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid)
        AND m.status = 'active'
    )
  );

ALTER POLICY provider_usage_events_worker_insert
  ON public.provider_usage_events
  WITH CHECK (
    workspace_id = (SELECT NULLIF(current_setting('key.workspace_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid)
        AND m.status = 'active'
    )
  );

ALTER POLICY provider_usage_events_worker_update
  ON public.provider_usage_events
  USING (
    workspace_id = (SELECT NULLIF(current_setting('key.workspace_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = (SELECT NULLIF(current_setting('key.workspace_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid)
        AND m.status = 'active'
    )
  );

ALTER POLICY max_subscriptions_self_access
  ON public.max_subscriptions
  USING (user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid))
  WITH CHECK (user_id = (SELECT NULLIF(current_setting('key.user_id', true), '')::uuid));

ALTER TABLE public.provider_model_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_model_pricing FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_model_pricing_restricted_runtime_read
  ON public.provider_model_pricing
  FOR SELECT TO key_app_runtime, key_worker
  USING (true);

CREATE INDEX IF NOT EXISTS provider_usage_events_pricing_rate_idx
  ON public.provider_usage_events (pricing_rate_id);
CREATE INDEX IF NOT EXISTS max_workspace_indexes_indexed_by_idx
  ON public.max_workspace_indexes (indexed_by);

INSERT INTO public.schema_migrations(version)
VALUES ('029_runtime_rls_and_fk_index_hardening.sql')
ON CONFLICT(version) DO NOTHING;
