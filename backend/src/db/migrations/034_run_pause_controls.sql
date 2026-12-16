ALTER TABLE public.runs
  ADD COLUMN IF NOT EXISTS paused_at timestamptz;

CREATE INDEX IF NOT EXISTS runs_worker_unpaused_idx
  ON public.runs (workspace_id, status, updated_at)
  WHERE paused_at IS NULL AND status IN ('queued','running');

