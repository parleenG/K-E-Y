import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/027_max_monitoring_alert_preferences.sql', import.meta.url), 'utf8');

test('MAX alert migration persists notification preferences and report-specific acknowledgement', () => {
  for (const column of [
    'notifications_enabled boolean NOT NULL DEFAULT true',
    'last_findings_hash text',
    'acknowledged_report_hash text',
    'acknowledged_at timestamptz'
  ]) assert.ok(migration.includes(column), 'migration must add ' + column);
});

test('MAX alert migration constrains report fingerprints to SHA-256 hexadecimal values', () => {
  assert.ok(migration.includes("last_findings_hash ~ '^[a-f0-9]{64}$'"));
  assert.ok(migration.includes("acknowledged_report_hash ~ '^[a-f0-9]{64}$'"));
});

test('MAX alert preference explicitly does not disable scheduled monitoring', () => {
  assert.ok(migration.includes('does not pause scheduled monitoring'));
});

test('MAX report hash worker privilege is column-scoped and write-only', () => {
  assert.ok(migration.includes('GRANT UPDATE (last_findings_hash) ON TABLE public.max_monitoring_jobs TO key_worker;'));
  assert.equal(migration.includes('GRANT SELECT ON TABLE public.max_monitoring_jobs TO key_worker;'), false);
  assert.equal(migration.includes('GRANT UPDATE ON TABLE public.max_monitoring_jobs TO key_worker;'), false);
});
