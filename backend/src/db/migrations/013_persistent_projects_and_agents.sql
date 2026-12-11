-- Persist project and specialist-agent configuration through the authenticated API.
-- RLS policies from the initial schema and migrations 011/012 remain authoritative.
GRANT SELECT, INSERT, UPDATE ON public.projects TO key_app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.agents TO key_app_runtime;

CREATE INDEX IF NOT EXISTS agents_workspace_updated_idx
  ON public.agents (workspace_id, updated_at DESC);
