-- Persist MAX's metadata-only workspace index. No prompts, instructions, chat titles,
-- provider credentials, chat contents, or generated source files are stored here.
CREATE TABLE public.max_workspace_indexes (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  indexed_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(snapshot) = 'object'),
  content_hash char(64) NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  indexed_items integer NOT NULL DEFAULT 0 CHECK (indexed_items >= 0),
  source_watermarks jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_watermarks) = 'object'),
  last_indexed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, indexed_by)
);

CREATE INDEX max_workspace_indexes_recent_idx
  ON public.max_workspace_indexes (workspace_id, last_indexed_at DESC);

ALTER TABLE public.max_workspace_indexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.max_workspace_indexes FORCE ROW LEVEL SECURITY;

CREATE POLICY max_workspace_indexes_member_access
  ON public.max_workspace_indexes
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND indexed_by = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = max_workspace_indexes.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND indexed_by = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = max_workspace_indexes.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

GRANT SELECT, INSERT, UPDATE ON TABLE public.max_workspace_indexes TO key_app_runtime;
