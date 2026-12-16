import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';
import { createAllowedOrigins, isAllowedOrigin } from '../security/origin-policy.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;

function apiError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}
function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
function validateWorkspace(value) {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw apiError(400, 'INVALID_WORKSPACE', 'A valid workspaceId is required.');
  }
}
function validateSessionId(value) {
  if (typeof value !== 'string' || !SESSION_ID.test(value)) {
    throw apiError(400, 'INVALID_SESSION_ID', 'Chat session ID is invalid.');
  }
}
function checkOrigin(req, { production, webOrigin }) {
  const allowedOrigins = createAllowedOrigins(webOrigin, production);
  if (!isAllowedOrigin(req.get('origin'), allowedOrigins, production)) {
    throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
  }
}
function validDate(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw apiError(400, 'INVALID_SESSION_DATE', 'Chat session timestamp is invalid.');
  return date;
}
function publicSession(row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function createChatSessionRouter({
  production = false,
  webOrigin = 'http://localhost:5173',
  databaseContext = { withUserTransaction, withWorkspaceTransaction }
} = {}) {
  const router = Router();
  const authenticate = createAuthMiddleware({ production, databaseContext });

  router.get('/', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    const workspaceId = req.query.workspaceId;
    validateWorkspace(workspaceId);
    const sessions = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        'SELECT id, workspace_id, project_id, title, created_at, updated_at FROM chat_sessions WHERE workspace_id=$1 AND owner_user_id=$2 ORDER BY updated_at DESC LIMIT 100',
        [workspaceId, req.auth.userId]
      );
      return result.rows.map(publicSession);
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ sessions });
  }));

  router.post('/', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req, { production, webOrigin });
    const body = req.body || {};
    const workspaceId = body.workspaceId;
    validateWorkspace(workspaceId);
    const id = body.id === undefined ? 'chat-' + randomUUID() : body.id;
    validateSessionId(id);
    const projectId = body.projectId ?? null;
    if (projectId !== null && !UUID.test(projectId)) throw apiError(400, 'INVALID_PROJECT', 'Project ID is invalid.');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 160) throw apiError(400, 'INVALID_SESSION_TITLE', 'Chat title is required and must be at most 160 characters.');
    const createdAt = validDate(body.createdAt, new Date());
    const updatedAt = validDate(body.updatedAt, createdAt);

    const session = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      if (projectId) {
        const project = await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2', [workspaceId, projectId]);
        if (!project.rowCount) throw apiError(404, 'PROJECT_NOT_FOUND', 'Project not found in this workspace.');
      }
      const inserted = await db.query(
        `INSERT INTO chat_sessions (id, workspace_id, project_id, owner_user_id, title, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (workspace_id,id) DO UPDATE
           SET project_id=EXCLUDED.project_id, title=EXCLUDED.title,
               updated_at=GREATEST(chat_sessions.updated_at, EXCLUDED.updated_at)
           WHERE chat_sessions.owner_user_id=EXCLUDED.owner_user_id
         RETURNING id, workspace_id, project_id, title, created_at, updated_at`,
        [id, workspaceId, projectId, req.auth.userId, title, createdAt, updatedAt]
      );
      if (!inserted.rowCount) throw apiError(409, 'SESSION_ID_CONFLICT', 'This chat session ID belongs to another account.');
      return publicSession(inserted.rows[0]);
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ session });
  }));

  router.patch('/:id', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req, { production, webOrigin });
    const workspaceId = req.body?.workspaceId || req.query.workspaceId;
    validateWorkspace(workspaceId);
    validateSessionId(req.params.id);
    const title = req.body?.title;
    if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.trim().length > 160)) {
      throw apiError(400, 'INVALID_SESSION_TITLE', 'Chat title must contain 1–160 characters.');
    }
    const session = await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const result = await db.query(
        'UPDATE chat_sessions SET title=COALESCE($4,title), updated_at=now() WHERE workspace_id=$1 AND owner_user_id=$2 AND id=$3 RETURNING id,workspace_id,project_id,title,created_at,updated_at',
        [workspaceId, req.auth.userId, req.params.id, title === undefined ? null : title.trim()]
      );
      if (!result.rowCount) throw apiError(404, 'SESSION_NOT_FOUND', 'Chat session not found.');
      return publicSession(result.rows[0]);
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ session });
  }));

  router.delete('/:id', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req, { production, webOrigin });
    const workspaceId = req.query.workspaceId || req.body?.workspaceId;
    validateWorkspace(workspaceId);
    validateSessionId(req.params.id);
    await databaseContext.withWorkspaceTransaction(req.auth.userId, workspaceId, async (db) => {
      const found = await db.query(
        'SELECT id FROM chat_sessions WHERE workspace_id=$1 AND owner_user_id=$2 AND id=$3 FOR UPDATE',
        [workspaceId, req.auth.userId, req.params.id]
      );
      if (!found.rowCount) throw apiError(404, 'SESSION_NOT_FOUND', 'Chat session not found.');
      await db.query('UPDATE runs SET chat_session_id=NULL WHERE workspace_id=$1 AND chat_session_id=$2', [workspaceId, req.params.id]);
      await db.query('DELETE FROM chat_sessions WHERE workspace_id=$1 AND owner_user_id=$2 AND id=$3', [workspaceId, req.auth.userId, req.params.id]);
      await db.query(
        'INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId, req.auth.userId, 'chat_session.deleted', 'chat_session', req.params.id, {}]
      );
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ deleted: true });
  }));

  return router;
}
