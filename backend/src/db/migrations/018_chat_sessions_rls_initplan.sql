-- Keep the chat-session RLS predicate initplan-friendly and cover its project FK.
CREATE INDEX chat_sessions_workspace_project_idx
  ON public.chat_sessions (workspace_id, project_id)
  WHERE project_id IS NOT NULL;

ALTER POLICY chat_sessions_owner_access ON public.chat_sessions
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND owner_user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = chat_sessions.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND owner_user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = chat_sessions.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

INSERT INTO public.schema_migrations(version)
VALUES ('018_chat_sessions_rls_initplan.sql')
ON CONFLICT (version) DO NOTHING;
