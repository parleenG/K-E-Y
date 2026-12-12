import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('MAX monitoring worker has read-only grants for indexed run metadata', async () => {
  const migration = await readFile(new URL('../src/db/migrations/026_max_monitoring_worker_run_metadata.sql', import.meta.url), 'utf8');
  assert.match(migration, /GRANT SELECT ON TABLE public\.workspace_memberships, public\.runs, public\.run_tasks TO key_worker;/);
  assert.doesNotMatch(migration, /GRANT (?:INSERT|UPDATE|DELETE|ALL)/i);
});
