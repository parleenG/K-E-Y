-- Phase 4: user-owned episodic memory with strict worker scoping.
-- Episodic entries are compact handoffs only, not full task transcripts or provider outputs.
CREATE INDEX IF NOT EXISTS memory_items_user_episodes_recent_idx
  ON public.memory_items (workspace_id,owner_user_id,updated_at DESC)
  WHERE scope='task' AND source_type='run_episode';

CREATE INDEX IF NOT EXISTS memory_items_user_episodes_fts_idx
  ON public.memory_items USING GIN (
    to_tsvector('simple',COALESCE(content,'')||' '||COALESCE(metadata->>'title',''))
  )
  WHERE scope='task' AND source_type='run_episode';

GRANT SELECT, INSERT ON public.memory_items TO key_worker;

CREATE POLICY worker_user_episode_select ON public.memory_items
  FOR SELECT TO key_worker
  USING (
    scope='task'
    AND source_type='run_episode'
    AND owner_user_id=(SELECT NULLIF(current_setting('key.user_id',true),'')::uuid)
    AND workspace_id=(SELECT NULLIF(current_setting('key.workspace_id',true),'')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=memory_items.workspace_id
        AND m.user_id=memory_items.owner_user_id
        AND m.status='active'
    )
  );

CREATE POLICY worker_user_episode_insert ON public.memory_items
  FOR INSERT TO key_worker
  WITH CHECK (
    scope='task'
    AND source_type='run_episode'
    AND owner_user_id=(SELECT NULLIF(current_setting('key.user_id',true),'')::uuid)
    AND workspace_id=(SELECT NULLIF(current_setting('key.workspace_id',true),'')::uuid)
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=memory_items.workspace_id
        AND m.user_id=memory_items.owner_user_id
        AND m.status='active'
    )
  );
