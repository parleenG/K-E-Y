-- Distinguish compound-team model calls from provider fallback routes.
-- Existing provider usage rows remain call_index=0 and keep route_index 0..3.
ALTER TABLE public.provider_usage_events
  ADD COLUMN call_index smallint NOT NULL DEFAULT 0
  CHECK (call_index BETWEEN 0 AND 15);

ALTER TABLE public.provider_usage_events
  DROP CONSTRAINT IF EXISTS provider_usage_events_workspace_id_task_id_attempt_number_route_index_key;

ALTER TABLE public.provider_usage_events
  ADD CONSTRAINT provider_usage_events_task_call_route_unique
  UNIQUE (workspace_id, task_id, attempt_number, call_index, route_index);

DROP INDEX IF EXISTS public.provider_usage_events_run_task_idx;
CREATE INDEX provider_usage_events_run_task_idx
  ON public.provider_usage_events (workspace_id, run_id, task_id, attempt_number, call_index, route_index);
