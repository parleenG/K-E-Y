import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';
import { hasMaxProAccess, readMaxSubscription } from '../max/subscription.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function apiError(status, code, message) { const error = new Error(message); error.status = status; error.code = code; return error; }
function asyncRoute(fn) { return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }
function validateWorkspace(value) { if (typeof value !== 'string' || !UUID.test(value)) throw apiError(400, 'INVALID_WORKSPACE', 'A valid workspaceId is required.'); }

export function createMaxMonitoringRouter({
  production = false,
  webOrigin = 'http://localhost:5173',
  databaseContext = { withUserTransaction, withWorkspaceTransaction }
} = {}) {
  const router = Router();
  const authenticate = createAuthMiddleware({ production, databaseContext });
  function checkOrigin(req) {
    const origin = req.get('origin');
    if ((production && !origin) || (origin && origin !== webOrigin)) throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
  }
  async function requireMaxPro(userId) {
    const subscription = await readMaxSubscription(databaseContext, userId);
    if (!hasMaxProAccess(subscription)) throw apiError(403, 'MAX_PRO_REQUIRED', 'Automatic workspace monitoring is available with MAX Pro.');
  }
  function serialize(row) {
    const hasReport = !!row?.last_findings_hash;
    const acknowledged = hasReport && row.acknowledged_report_hash === row.last_findings_hash;
    const hasFindings = Array.isArray(row?.last_findings?.findings) && row.last_findings.findings.length > 0;
    return row ? {
      enabled: row.enabled,
      intervalSeconds: row.interval_seconds,
      lastScannedAt: row.last_scanned_at,
      nextRunAt: row.next_run_at,
      lastErrorCode: row.last_error_code,
      report: row.last_findings,
      reportHash: row.last_findings_hash,
      notificationsEnabled: row.notifications_enabled !== false,
      reportAcknowledged: acknowledged,
      acknowledgedAt: acknowledged ? row.acknowledged_at : null,
      hasUnacknowledgedReport: hasReport && !acknowledged,
      showInAppAlert: hasReport && hasFindings && !acknowledged && row.notifications_enabled !== false
    } : {
      enabled: false, intervalSeconds: 21600, lastScannedAt: null,
      nextRunAt: null, lastErrorCode: null, report: null,
      notificationsEnabled: true, reportAcknowledged: false,
      acknowledgedAt: null, hasUnacknowledgedReport: false, showInAppAlert: false
    };
  }

  router.get('/', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    const workspaceId = req.query.workspaceId;
    validateWorkspace(workspaceId);
    await requireMaxPro(req.auth.userId);
    const row = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        'SELECT enabled,interval_seconds,last_scanned_at,next_run_at,last_error_code,last_findings,notifications_enabled,last_findings_hash,acknowledged_report_hash,acknowledged_at FROM public.max_monitoring_jobs WHERE workspace_id=$1 AND user_id=$2 LIMIT 1',
        [workspaceId, req.auth.userId]
      );
      return result.rows[0] || null;
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ monitoring: serialize(row) });
  }));

  router.put('/', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req);
    const { workspaceId, enabled } = req.body || {};
    validateWorkspace(workspaceId);
    if (typeof enabled !== 'boolean') throw apiError(400, 'INVALID_MONITORING_SETTING', 'enabled must be a boolean.');
    if (enabled) await requireMaxPro(req.auth.userId);
    const row = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        `INSERT INTO public.max_monitoring_jobs(id,workspace_id,user_id,enabled,next_run_at)
         VALUES($1,$2,$3,$4,CASE WHEN $4 THEN now() ELSE now()+interval '1 day' END)
         ON CONFLICT(workspace_id,user_id) DO UPDATE SET
           enabled=EXCLUDED.enabled,
           next_run_at=CASE WHEN EXCLUDED.enabled THEN now() ELSE max_monitoring_jobs.next_run_at END,
           lease_until=NULL,leased_by=NULL,lease_token=NULL,last_error_code=NULL,updated_at=now()
         RETURNING enabled,interval_seconds,last_scanned_at,next_run_at,last_error_code,last_findings,notifications_enabled,last_findings_hash,acknowledged_report_hash,acknowledged_at`,
        [randomUUID(), workspaceId, req.auth.userId, enabled]
      );
      return result.rows[0];
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ monitoring: serialize(row) });
  }));

  router.put('/preferences', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req);
    const { workspaceId, notificationsEnabled } = req.body || {};
    validateWorkspace(workspaceId);
    if (typeof notificationsEnabled !== 'boolean') throw apiError(400, 'INVALID_NOTIFICATION_PREFERENCE', 'notificationsEnabled must be a boolean.');
    await requireMaxPro(req.auth.userId);
    const row = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        `INSERT INTO public.max_monitoring_jobs(id,workspace_id,user_id,enabled,next_run_at,notifications_enabled)
         VALUES($1,$2,$3,false,now()+interval '1 day',$4)
         ON CONFLICT(workspace_id,user_id) DO UPDATE SET
           notifications_enabled=EXCLUDED.notifications_enabled,updated_at=now()
         RETURNING enabled,interval_seconds,last_scanned_at,next_run_at,last_error_code,last_findings,notifications_enabled,last_findings_hash,acknowledged_report_hash,acknowledged_at`,
        [randomUUID(), workspaceId, req.auth.userId, notificationsEnabled]
      );
      return result.rows[0];
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ monitoring: serialize(row) });
  }));

  router.post('/acknowledge', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req);
    const { workspaceId, reportHash } = req.body || {};
    validateWorkspace(workspaceId);
    if (typeof reportHash !== 'string' || !/^[a-f0-9]{64}$/.test(reportHash)) throw apiError(400, 'INVALID_REPORT_HASH', 'A valid reportHash is required.');
    await requireMaxPro(req.auth.userId);
    const row = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        `UPDATE public.max_monitoring_jobs
         SET acknowledged_report_hash=$3,acknowledged_at=now(),updated_at=now()
         WHERE workspace_id=$1 AND user_id=$2 AND last_findings_hash=$3
         RETURNING enabled,interval_seconds,last_scanned_at,next_run_at,last_error_code,last_findings,notifications_enabled,last_findings_hash,acknowledged_report_hash,acknowledged_at`,
        [workspaceId, req.auth.userId, reportHash]
      );
      if (!result.rowCount) throw apiError(409, 'REPORT_CHANGED', 'A newer monitoring report is available. Review the latest report before acknowledging it.');
      return result.rows[0];
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ monitoring: serialize(row) });
  }));

  return router;
}
