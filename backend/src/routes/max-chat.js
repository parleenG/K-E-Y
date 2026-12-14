import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction } from '../db/pool.js';
import { createAllowedOrigins, isAllowedOrigin } from '../security/origin-policy.js';

function apiError(status, code, message) { const error = new Error(message); error.status = status; error.code = code; return error; }
function asyncRoute(fn) { return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }

export function createMaxChatRouter({
  production = false,
  webOrigin = 'http://localhost:5173',
  databaseContext = { withUserTransaction },
  inferenceAdapter = null,
  rateLimitFactory
} = {}) {
  const router = Router();
  const allowedOrigins = createAllowedOrigins(webOrigin, production);
  const authenticate = createAuthMiddleware({ production, databaseContext });
  const limiter = rateLimitFactory
    ? rateLimitFactory({ scope: 'max-chat', windowMs: 60000, limit: 20, keyGenerator: (req) => req.auth?.userId || req.ip || 'unknown' })
    : rateLimit({ windowMs: 60000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });

  router.post('/', authenticate, limiter, asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.auth?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to chat with MAX.' } });
    if (!isAllowedOrigin(req.get('origin'), allowedOrigins, production)) {
      throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
    if (!inferenceAdapter?.configured || typeof inferenceAdapter.generate !== 'function') {
      return res.status(503).json({ error: { code: 'MAX_INFERENCE_NOT_CONFIGURED', message: 'MAX managed intelligence is not configured yet. MAX can still guide you through K.E.Y. features and available reports.' } });
    }
    const result = await inferenceAdapter.generate({ messages: req.body?.messages });
    if (typeof result?.text !== 'string' || !result.text.trim()) throw apiError(502, 'MAX_INFERENCE_RESPONSE_INVALID', 'MAX managed intelligence returned an empty response.');
    return res.json({ reply: result.text.trim().slice(0, 6000), model: result.model || null, inference: 'key-managed' });
  }));

  return router;
}
