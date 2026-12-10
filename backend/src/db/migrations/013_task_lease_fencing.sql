ALTER TABLE run_tasks
  ADD COLUMN IF NOT EXISTS lease_token uuid;

COMMENT ON COLUMN run_tasks.lease_token IS
  'Fencing token for the current worker attempt; stale attempts cannot settle a task after ownership changes.';
