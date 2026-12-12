import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../src/db/migrations/027_max_monitoring_alert_preferences.sql', import.meta.url), 'utf8');

test('MAX alert preferences default to enabled without changing monitoring opt-in', () => {
  assert.match(migration, /ADD COLUMN notifications_enabled boolean NOT NULL DEFAULT true/);
  assert.match(migration, /ADD COLUMN last_findings_hash text/);
  assert.match(migration, /ADD COLUMN acknowledged_report_hash text/);
  assert.match(migration, /ADD COLUMN acknowledged_at timestamptz/);
  assert.doesNotMatch(migration, /UPDATE public\.max_monitoring_jobs\s+SET enabled\s*=/i);
});

test('MAX report and acknowledgement hashes are constrained to SHA-256 hex', () => {
  assert.match(migration, /last_findings_hash ~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(migration, /acknowledged_report_hash ~ '\^\[a-f0-9\]\{64\}\$'/);
});

test('alert preference migration does not broaden database role privileges', () => {
  assert.doesNotMatch(migration, /\bGRANT\b|\bREVOKE\b/i);
});
