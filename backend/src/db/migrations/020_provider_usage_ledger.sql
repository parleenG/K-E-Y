-- Provider-call usage telemetry. This table intentionally stores only allowlisted
-- numeric usage fields and routing metadata; never prompts, outputs, credentials,
-- or raw provider response bodies.
CREATE UNIQUE INDEX IF NOT EXISTS run_tasks_workspace_run_task_id_unique
  ON public.run_tasks (workspace_id, run_id, id);

CREATE TABLE public.provider_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  run_id uuid NOT NULL,
  task_id uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  route_index smallint NOT NULL CHECK (route_index BETWEEN 0 AND 3),
  provider_connection_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN (
    'openai','anthropic','gemini','deepseek','groq','mistral',
    'openrouter','xai','perplexity'
  )),
  model_id text NOT NULL CHECK (length(model_id) BETWEEN 1 AND 200),
  outcome text NOT NULL DEFAULT 'started'
    CHECK (outcome IN ('started','succeeded','failed','unknown')),
  usage_status text NOT NULL DEFAULT 'missing'
    CHECK (usage_status IN ('reported','partial','missing')),
  input_tokens bigint CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens bigint CHECK (output_tokens IS NULL OR output_tokens >= 0),
  cached_input_tokens bigint CHECK (cached_input_tokens IS NULL OR cached_input_tokens >= 0),
  cache_creation_input_tokens bigint CHECK (cache_creation_input_tokens IS NULL OR cache_creation_input_tokens >= 0),
  reasoning_output_tokens bigint CHECK (reasoning_output_tokens IS NULL OR reasoning_output_tokens >= 0),
  provider_total_tokens bigint CHECK (provider_total_tokens IS NULL OR provider_total_tokens >= 0),
  http_status smallint CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  latency_ms integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[A-Z0-9_]{1,64}$'),
  started_at timestamptz NOT NULL DEFAULT now(),
  response_received_at timestamptz,
  completed_at timestamptz,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, task_id, attempt_number, route_index),
  FOREIGN KEY (workspace_id, run_id, task_id)
    REFERENCES public.run_tasks (workspace_id, run_id, id) ON DELETE CASCADE
);

CREATE INDEX provider_usage_events_workspace_recent_idx
  ON public.provider_usage_events (workspace_id, started_at DESC);
CREATE INDEX provider_usage_events_run_task_idx
  ON public.provider_usage_events (workspace_id, run_id, task_id, attempt_number, route_index);

ALTER TABLE public.provider_usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_usage_events FORCE ROW LEVEL SECURITY;

CREATE POLICY provider_usage_events_app_read
  ON public.provider_usage_events
  FOR SELECT TO key_app_runtime
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  );

CREATE POLICY provider_usage_events_worker_read
  ON public.provider_usage_events
  FOR SELECT TO key_worker
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  );

CREATE POLICY provider_usage_events_worker_insert
  ON public.provider_usage_events
  FOR INSERT TO key_worker
  WITH CHECK (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  );

CREATE POLICY provider_usage_events_worker_update
  ON public.provider_usage_events
  FOR UPDATE TO key_worker
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = provider_usage_events.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  );

REVOKE ALL ON TABLE public.provider_usage_events FROM PUBLIC;
DO $roles$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.provider_usage_events FROM %I', role_name);
    END IF;
  END LOOP;
END
$roles$;
GRANT SELECT ON TABLE public.provider_usage_events TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.provider_usage_events TO key_worker;
