import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const start = app.indexOf('function SREObservabilityWorkspace');
const end = app.indexOf('\nfunction SettingsWorkspace', start);
const sre = app.slice(start, end);

test('telemetry view reports service data only when returned by the API', () => {
  assert.match(sre, /fetch\('\/api\/v1\/metrics'/);
  assert.match(sre, /throw new Error\(data\.message \|\| 'Server telemetry is not available\.'/);
  assert.match(sre, /Runtime metrics unavailable/);
  assert.match(sre, /metricsSnapshot\?\.queue/);
  assert.match(sre, /metricsSnapshot\?\.http/);
  assert.match(sre, /metricsSnapshot\.quota\.runsToday != null && metricsSnapshot\.quota\.dailyRunLimit != null/);
});

test('telemetry view contains no invented infrastructure or circuit-breaker state', () => {
  assert.doesNotMatch(sre, /In-Browser Worker|PostgreSQL \/ SQLite WAL|Circuit Breaker|SLO <|8787/);
  assert.match(sre, /Provider connection status/);
  assert.match(sre, /p\.status \|\| 'status unavailable'/);
});

test('settings do not expose invitation controls when the server lacks that API', () => {
  const start = app.indexOf('function SettingsWorkspace');
  const end = app.indexOf('\nfunction MyBuildsWorkspace', start);
  const settings = app.slice(start, end);
  assert.match(settings, /setInvitationService\('unavailable'\)/);
  assert.match(settings, /invitationService === 'available' && <form/);
  assert.match(settings, /server does not provide the invitations API/);
});
