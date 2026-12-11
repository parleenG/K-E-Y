import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthMiddleware } from './auth.js';

const MAX_TEXT_LENGTH = 12000;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/ogg']);

function configuredService() {
  const raw = process.env.OMNIVOICE_SERVICE_URL;
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  return url.toString().replace(/\/$/, '');
}

export function createVoiceRouter({ production = false, fetchImpl = fetch } = {}) {
  const router = Router();
  const authenticate = createAuthMiddleware({ production });
  const limiter = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });

  router.post('/speech', limiter, authenticate, async (req, res, next) => {
    try {
      if (!req.auth?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to use voice output.' } });
      const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
      if (!input || input.length > MAX_TEXT_LENGTH) return res.status(400).json({ error: { code: 'INVALID_SPEECH_INPUT', message: 'Speech text must contain 1–12000 characters.' } });
      const serviceUrl = configuredService();
      const token = process.env.OMNIVOICE_SERVICE_TOKEN;
      if (!serviceUrl || !token) return res.status(503).json({ error: { code: 'VOICE_SERVICE_UNAVAILABLE', message: 'OmniVoice speech service is not configured.' } });

      const response = await fetchImpl(serviceUrl + '/v1/audio/speech', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(90_000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ input, model: process.env.OMNIVOICE_MODEL || 'k2-fsa/OmniVoice', response_format: 'wav' })
      });
      if (!response.ok) return res.status(502).json({ error: { code: 'VOICE_GENERATION_FAILED', message: 'OmniVoice could not generate this audio.' } });
      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_TYPES.has(contentType)) return res.status(502).json({ error: { code: 'VOICE_AUDIO_TYPE_INVALID', message: 'Voice service returned an unsupported audio format.' } });
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length || audio.length > MAX_AUDIO_BYTES) return res.status(502).json({ error: { code: 'VOICE_AUDIO_SIZE_INVALID', message: 'Voice service returned an invalid audio size.' } });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(audio.length));
      return res.status(200).send(audio);
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return res.status(504).json({ error: { code: 'VOICE_TIMEOUT', message: 'Speech generation timed out.' } });
      return next(error);
    }
  });
  return router;
}
