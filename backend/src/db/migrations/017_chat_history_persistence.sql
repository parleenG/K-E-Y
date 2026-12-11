-- Persist chat history in the shared Supabase database and associate runs with threads.
CREATE TABLE public.chat_sessions (
  id text NOT NULL CHECK (char_length(id) BETWEEN 1 AND 80 AND id ~ '^[A-Za-z0-9_-]+$'),
  workspace_id uuid NOT NULL,
  project_id uuid,
  owner_user_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, project_id)
    REFERENCES public.projects(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, owner_user_id)
    REFERENCES public.workspace_memberships(workspace_id, user_id) ON DELETE CASCADE
);

CREATE INDEX chat_sessions_owner_recent_idx
  ON public.chat_sessions (workspace_id, owner_user_id, updated_at DESC);

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions FORCE ROW LEVEL SECURITY;

CREATE POLICY chat_sessions_owner_access ON public.chat_sessions
  USING (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND owner_user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = chat_sessions.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('key.workspace_id', true), '')::uuid
    AND owner_user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = chat_sessions.workspace_id
        AND m.user_id = NULLIF(current_setting('key.user_id', true), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER TABLE public.runs ADD COLUMN chat_session_id text;
ALTER TABLE public.runs
  ADD CONSTRAINT runs_workspace_chat_session_fkey
  FOREIGN KEY (workspace_id, chat_session_id)
  REFERENCES public.chat_sessions(workspace_id, id)
  ON DELETE RESTRICT;

CREATE INDEX runs_workspace_chat_session_idx
  ON public.runs (workspace_id, chat_session_id)
  WHERE chat_session_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_sessions TO key_app_runtime;

INSERT INTO public.schema_migrations(version)
VALUES ('017_chat_history_persistence.sql')
ON CONFLICT (version) DO NOTHING;
