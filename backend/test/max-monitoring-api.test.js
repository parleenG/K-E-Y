import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createMaxMonitoringRouter } from '../src/routes/max-monitoring.js';

function fixture(subscription = { plan_code: 'pro', subscription_status: 'active', current_period_end: new Date(Date.now() + 86400000) }) {
  const userId = randomUUID(), workspaceId = randomUUID(), secret = 'A'.repeat(64);
  let saved = null;
  const db = {
    async query(sql, values = []) {
      if (sql.includes('SELECT u.id,u.email,u.display_name')) return { rowCount: 1, rows: [{ id: userId, email: 'monitor@key.test', display_name: 'MAX User', email_verified_at: null, age_attested_at: new Date(), created_at: new Date() }] };
      if (sql.startsWith('UPDATE sessions')) return { rowCount: 1, rows: [] };
      if (sql.includes('SELECT w.id,w.name,m.role')) return { rowCount: 1, rows: [{ id: workspaceId, name: 'Workspace', role: 'owner' }] };
      if (sql.includes('FROM public.max_subscriptions')) return { rowCount: subscription ? 1 : 0, rows: subscription ? [subscription] : [] };
      if (sql.includes('FROM public.max_monitoring_jobs')) return { rowCount: saved ? 1 : 0, rows: saved ? [saved] : [] };
      if (sql.includes('INSERT INTO public.max_monitoring_jobs')) {
        const preferencesOnly = sql.includes('next_run_at,notifications_enabled');
        saved = { ...(saved || {}), enabled: preferencesOnly ? false : values[3], interval_seconds: 21600, last_scanned_at: null, next_run_at: new Date(), last_error_code: null, last_findings: saved?.last_findings ?? {}, notifications_enabled: preferencesOnly ? values[3] : (saved?.notifications_enabled ?? true), last_findings_hash: saved?.last_findings_hash ?? null, acknowledged_report_hash: saved?.acknowledged_report_hash ?? null, acknowledged_at: saved?.acknowledged_at ?? null };
        return { rowCount: 1, rows: [saved] };
      }
      if (sql.includes('UPDATE public.max_monitoring_jobs')) {
        if (!saved?.last_findings_hash || saved.last_findings_hash !== values[2]) return { rowCount: 0, rows: [] };
        saved.acknowledged_report_hash = saved.last_findings_hash;
        saved.acknowledged_at = new Date();
        return { rowCount: 1, rows: [saved] };
      }
      throw new Error('Unexpected SQL in MAX monitoring API test: ' + sql);
    }
  };
  const databaseContext = {
    async withUserTransaction(id, operation) { assert.equal(id, userId); return operation(db); },
    async withWorkspaceTransaction(id, wid, operation) { assert.equal(id, userId); assert.equal(wid, workspaceId); return operation(db); }
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/max/monitoring', createMaxMonitoringRouter({ databaseContext }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }));
  return { app, userId, workspaceId, secret, getSaved: () => saved };
}

async function withServer(fx, callback) {
  const server = fx.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try { return await callback('http://127.0.0.1:' + server.address().port + '/api/v1/max/monitoring'); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('MAX Pro user can enable and inspect scheduled workspace monitoring', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const enabled = await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    assert.equal(enabled.status, 200);
    assert.equal((await enabled.json()).monitoring.enabled, true);
    assert.equal(fx.getSaved().enabled, true);
    const read = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).monitoring.intervalSeconds, 21600);
  });
});

test('MAX Free cannot enable background monitoring', async () => {
  const fx = fixture({ plan_code: 'free', subscription_status: 'inactive' });
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const response = await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'MAX_PRO_REQUIRED');
    assert.equal(fx.getSaved(), null);
  });
});


test('MAX Pro can independently control in-app alert visibility and acknowledge the exact report', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const preference = await fetch(base + '/preferences', { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, notificationsEnabled: false }) });
    assert.equal(preference.status, 200);
    assert.equal((await preference.json()).monitoring.notificationsEnabled, false);
    assert.equal(fx.getSaved().enabled, false, 'notification preference must not enable or pause monitoring');
    const monitoring = await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    assert.equal(monitoring.status, 200);
    assert.equal((await monitoring.json()).monitoring.notificationsEnabled, false, 'enabling monitoring must preserve the alert preference');

    fx.getSaved().last_findings = { generatedAt: '2026-12-12T12:00:00.000Z', findings: [{ type: 'failed_workflows' }] };
    fx.getSaved().last_findings_hash = 'a'.repeat(64);
    const acknowledged = await fetch(base + '/acknowledge', { method: 'POST', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, reportHash: 'a'.repeat(64) }) });
    assert.equal(acknowledged.status, 200);
    const body = await acknowledged.json();
    assert.equal(body.monitoring.reportAcknowledged, true);
    assert.equal(body.monitoring.hasUnacknowledgedReport, false);
    assert.equal(fx.getSaved().acknowledged_report_hash, 'a'.repeat(64));

    fx.getSaved().last_findings_hash = 'b'.repeat(64);
    const refreshed = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal(refreshed.status, 200);
    const refreshedBody = (await refreshed.json()).monitoring;
    assert.equal(refreshedBody.reportAcknowledged, false, 'a new report hash must require a fresh acknowledgement');
    assert.equal(refreshedBody.hasUnacknowledgedReport, true, 'review state is independent of notification preference');
    assert.equal(refreshedBody.showInAppAlert, false, 'muting notifications hides the alert indicator only');
    const unmuted = await fetch(base + '/preferences', { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, notificationsEnabled: true }) });
    assert.equal(unmuted.status, 200);
    const unmutedBody = (await unmuted.json()).monitoring;
    assert.equal(unmutedBody.hasUnacknowledgedReport, true);
    assert.equal(unmutedBody.showInAppAlert, true, 'unmuting restores the in-app alert for the same unreviewed report');
  });
});

test('MAX monitoring acknowledgement requires an existing report', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    const response = await fetch(base + '/acknowledge', { method: 'POST', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, reportHash: 'a'.repeat(64) }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'REPORT_CHANGED');
  });
});


test('MAX cannot acknowledge a report that changed after it was displayed', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    fx.getSaved().last_findings_hash = 'b'.repeat(64);
    const response = await fetch(base + '/acknowledge', { method: 'POST', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, reportHash: 'a'.repeat(64) }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'REPORT_CHANGED');
    assert.equal(fx.getSaved().acknowledged_report_hash, null);
  });
});


test('MAX Free cannot change Pro-only alert preferences or acknowledge monitoring reports', async () => {
  const fx = fixture({ plan_code: 'free', subscription_status: 'inactive' });
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const preference = await fetch(base + '/preferences', {
      method: 'PUT', headers,
      body: JSON.stringify({ workspaceId: fx.workspaceId, notificationsEnabled: false })
    });
    assert.equal(preference.status, 403);
    assert.equal((await preference.json()).error.code, 'MAX_PRO_REQUIRED');
    assert.equal(fx.getSaved(), null);

    const acknowledgement = await fetch(base + '/acknowledge', {
      method: 'POST', headers,
      body: JSON.stringify({ workspaceId: fx.workspaceId, reportHash: 'a'.repeat(64) })
    });
    assert.equal(acknowledgement.status, 403);
    assert.equal((await acknowledgement.json()).error.code, 'MAX_PRO_REQUIRED');
    assert.equal(fx.getSaved(), null);
  });
});

test('MAX does not raise an in-app alert for an empty monitoring report', async () => {
  const fx = fixture();
  await withServer(fx, async (base) => {
    const headers = { cookie: 'key_session=' + fx.userId + '.' + fx.secret, origin: 'http://localhost:5173', 'content-type': 'application/json' };
    await fetch(base, { method: 'PUT', headers, body: JSON.stringify({ workspaceId: fx.workspaceId, enabled: true }) });
    fx.getSaved().last_findings = { findings: [] };
    fx.getSaved().last_findings_hash = 'c'.repeat(64);
    const clean = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    const cleanState = (await clean.json()).monitoring;
    assert.equal(cleanState.hasUnacknowledgedReport, true, 'the exact clean report remains available for review');
    assert.equal(cleanState.showInAppAlert, false, 'a clean report must not raise an alert dot');

    fx.getSaved().last_findings = { findings: [{ id: 'failed-build', severity: 'warning' }] };
    fx.getSaved().last_findings_hash = 'd'.repeat(64);
    const findings = await fetch(base + '?workspaceId=' + fx.workspaceId, { headers });
    assert.equal((await findings.json()).monitoring.showInAppAlert, true, 'recorded findings raise an in-app alert when notifications are enabled');
  });
});
