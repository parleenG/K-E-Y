ALTER TABLE run_tasks ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
CREATE INDEX IF NOT EXISTS run_tasks_ready_schedule_idx
  ON run_tasks (next_attempt_at, created_at)
  WHERE status='ready';
