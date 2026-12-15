-- Let the isolated worker read project memory and publish compact agent handoffs.
GRANT SELECT, INSERT ON public.memory_items TO key_worker;

CREATE POLICY worker_project_memory_select ON public.memory_items
  FOR SELECT TO key_worker
  USING (
    scope='project'
    AND workspace_id=(SELECT NULLIF(current_setting('key.workspace_id',true),'')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=memory_items.workspace_id
        AND m.user_id=(SELECT NULLIF(current_setting('key.user_id',true),'')::uuid)
        AND m.status='active'
    )
  );

CREATE POLICY worker_project_memory_insert ON public.memory_items
  FOR INSERT TO key_worker
  WITH CHECK (
    scope='project'
    AND source_type='agent_handoff'
    AND owner_user_id=(SELECT NULLIF(current_setting('key.user_id',true),'')::uuid)
    AND workspace_id=(SELECT NULLIF(current_setting('key.workspace_id',true),'')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=memory_items.workspace_id
        AND m.user_id=(SELECT NULLIF(current_setting('key.user_id',true),'')::uuid)
        AND m.status='active'
    )
  );

CREATE INDEX IF NOT EXISTS memory_items_project_fts_idx
  ON public.memory_items USING GIN (
    to_tsvector('simple',COALESCE(content,'')||' '||COALESCE(metadata->>'title',''))
  )
  WHERE scope='project';
