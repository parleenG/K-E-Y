-- Enable the existing project memory store through the least-privilege API role.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.memory_items TO key_app_runtime;

CREATE INDEX IF NOT EXISTS memory_items_project_updated_idx
  ON public.memory_items (workspace_id, project_id, updated_at DESC)
  WHERE scope='project';
