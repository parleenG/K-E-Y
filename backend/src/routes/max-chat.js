import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';
import { hasMaxProAccess, readMaxSubscription } from '../max/subscription.js';

function apiError(status, code, message) { const error = new Error(message); error.status = status; error.code = code; return error; }
function asyncRoute(fn) { return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }

function countStatuses(items = []) {
  return items.reduce((counts, item) => {
    const status = String(item.status || 'unknown').toLowerCase();
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});
}

function createWorkspaceContext(snapshot, workspace, lastIndexedAt) {
  const projects = (snapshot.projects || []).slice(0, 20).map(({ id, name, updatedAt }) => ({ id, name, updatedAt }));
  const agents = (snapshot.agents || []).slice(0, 30).map(({ name, role, status, modelId, updatedAt }) => ({ name, role, status, modelId, updatedAt }));
  const runs = (snapshot.runs || []).slice(0, 30).map(({ id, projectId, status, createdAt, updatedAt, completedAt }) => ({ id, projectId, status, createdAt, updatedAt, completedAt }));
  const tasks = (snapshot.tasks || []).slice(0, 40).map(({ taskKey, status, attemptCount, updatedAt, runId }) => ({ taskKey, status, attemptCount, updatedAt, runId }));
  const builds = (snapshot.builds || []).slice(0, 20).map(({ id, projectId, status, currentVersion, updatedAt }) => ({ id, projectId, status, currentVersion, updatedAt }));
  const providers = (snapshot.providers || []).slice(0, 15).map(({ provider, status, updatedAt }) => ({ provider, status, updatedAt }));
  return {
    source: 'member-scoped MAX metadata index',
    workspace: { name: String(workspace.name || 'Workspace').slice(0, 120) },
    lastIndexedAt,
    coverage: { projects: projects.length, agents: agents.length, runs: runs.length, tasks: tasks.length, builds: builds.length, providers: providers.length, windowLimit: 500 },
    counts: {
      projectCount: (snapshot.projects || []).length,
      agentStatuses: countStatuses(snapshot.agents),
      runStatuses: countStatuses(snapshot.runs),
      taskStatuses: countStatuses(snapshot.tasks),
      buildStatuses: countStatuses(snapshot.builds),
      providerStatuses: countStatuses(snapshot.providers)
    },
    projects, agents, recentRuns: runs, recentTasks: tasks, builds, providers,
    limitations: [
      'This is a bounded metadata snapshot, not live database state.',
      'Prompts, task instructions, chat contents, provider credentials and generated source are excluded.',
      'A source may be truncated at 500 records; absence does not prove a record does not exist.'
    ]
  };
}

export function createMaxChatRouter({
  production = false,
  webOrigin = 'http://localhost:5173',
  databaseContext = { withUserTransaction, withWorkspaceTransaction },
  inferenceAdapter = null,
  rateLimitFactory
} = {}) {
  const router = Router();
  const authenticate = createAuthMiddleware({ production, databaseContext });
  const limiter = rateLimitFactory
    ? rateLimitFactory({ scope: 'max-chat', windowMs: 60000, limit: 20, keyGenerator: (req) => req.auth?.userId || req.ip || 'unknown' })
    : rateLimit({ windowMs: 60000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });

  router.get('/status', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to check MAX service status.' } });
    const origin = req.get('origin');
    if ((production && !origin) || (origin && origin !== webOrigin)) throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ configured: inferenceAdapter?.configured === true && typeof inferenceAdapter?.generate === 'function' });
  }));

  router.post('/', authenticate, limiter, asyncRoute(async (req, res) => {
    if (!req.auth?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to chat with MAX.' } });
    const origin = req.get('origin');
    if ((production && !origin) || (origin && origin !== webOrigin)) throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    if (!inferenceAdapter?.configured || typeof inferenceAdapter.generate !== 'function') {
      return res.status(503).json({ error: { code: 'MAX_INFERENCE_NOT_CONFIGURED', message: 'MAX managed intelligence is not configured yet. MAX can still guide you through K.E.Y. features and available reports.' } });
    }

    let workspaceContext = null;
    if (req.body?.includeWorkspaceContext === true) {
      const subscription = await readMaxSubscription(databaseContext, req.auth.userId);
      if (!hasMaxProAccess(subscription)) throw apiError(403, 'MAX_PRO_REQUIRED', 'Workspace-aware conversations are available with MAX Pro.');
      const requestedWorkspaceId = typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : null;
      if (!requestedWorkspaceId) {
        throw apiError(409, 'WORKSPACE_REQUIRED', 'Select an active workspace before enabling workspace-aware MAX conversations.');
      }
      const workspace = req.auth.workspaces?.find((item) => item.id === requestedWorkspaceId);
      if (!workspace?.id) {
        throw apiError(403, 'WORKSPACE_ACCESS_DENIED', 'The selected workspace is not available to this account.');
      }
      if (workspace.id) {
        const row = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspace.id, async (db) => {
          const result = await db.query(
            'SELECT snapshot,last_indexed_at FROM public.max_workspace_indexes WHERE workspace_id=$1 AND indexed_by=$2',
            [workspace.id, req.auth.userId]
          );
          return result.rows[0] || null;
        });
        if (row) workspaceContext = createWorkspaceContext(row.snapshot || {}, workspace, row.last_indexed_at);
        else workspaceContext = { source: 'member-scoped MAX metadata index', workspace: { name: workspace.name || 'Workspace' }, available: false, message: 'No workspace index exists yet. Ask the user to run Index workspace before making workspace-specific claims.' };
      }
    }

    const result = workspaceContext
      ? await inferenceAdapter.generate({ messages: req.body?.messages, workspaceContext })
      : await inferenceAdapter.generate({ messages: req.body?.messages });
    if (typeof result?.text !== 'string' || !result.text.trim()) throw apiError(502, 'MAX_INFERENCE_RESPONSE_INVALID', 'MAX managed intelligence returned an empty response.');
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ reply: result.text.trim().slice(0, 6000), model: result.model || null, inference: 'key-managed', workspaceContext: workspaceContext ? (workspaceContext.available === false ? 'not-indexed' : 'included') : 'not-requested' });
  }));

  return router;
}
