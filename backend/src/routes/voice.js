import { Router } from 'express';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthMiddleware } from './auth.js';

const MAX_TEXT_LENGTH = 12000;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MAX_TRANSCRIPTION_RESPONSE_BYTES = 64 * 1024;
const ALLOWED_AUDIO_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/ogg']);

function upstreamSizeError() {
  const error = new Error('The configured voice service returned an oversized response.');
  error.code = 'UPSTREAM_RESPONSE_TOO_LARGE';
  return error;
}

export async function readLimitedResponse(response, maxBytes) {
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel();
    throw upstreamSizeError();
  }

  if (!response.body?.getReader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw upstreamSizeError();
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw upstreamSizeError();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function configuredService(name) {
  const raw = process.env[name];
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
      const serviceUrl = configuredService('OMNIVOICE_SERVICE_URL');
      const token = process.env.OMNIVOICE_SERVICE_TOKEN;
      if (!serviceUrl || !token) return res.status(503).json({ error: { code: 'VOICE_SERVICE_UNAVAILABLE', message: 'OmniVoice speech service is not configured.' } });
      const response = await fetchImpl(serviceUrl + '/v1/audio/speech', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ input, model: process.env.OMNIVOICE_MODEL || 'k2-fsa/OmniVoice', response_format: 'wav' })
      });
      if (!response.ok) return res.status(502).json({ error: { code: 'VOICE_GENERATION_FAILED', message: 'OmniVoice could not generate this audio.' } });
      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_TYPES.has(contentType)) return res.status(502).json({ error: { code: 'VOICE_AUDIO_TYPE_INVALID', message: 'Voice service returned an unsupported audio format.' } });
      const audio = await readLimitedResponse(response, MAX_AUDIO_BYTES);
      if (!audio.length) return res.status(502).json({ error: { code: 'VOICE_AUDIO_SIZE_INVALID', message: 'Voice service returned an invalid audio size.' } });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(audio.length));
      return res.status(200).send(audio);
    } catch (error) {
      if (error?.code === 'UPSTREAM_RESPONSE_TOO_LARGE') return res.status(502).json({ error: { code: 'VOICE_RESPONSE_TOO_LARGE', message: 'Voice service returned an oversized audio response.' } });
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return res.status(504).json({ error: { code: 'VOICE_TIMEOUT', message: 'Speech generation timed out.' } });
      return next(error);
    }
  });

  router.post('/transcriptions', limiter, authenticate, express.raw({ type: ['audio/webm', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/ogg'], limit: '15mb' }), async (req, res, next) => {
    try {
      if (!req.auth?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to use local transcription.' } });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > 15 * 1024 * 1024) return res.status(400).json({ error: { code: 'INVALID_AUDIO', message: 'A supported audio recording is required.' } });
      const serviceUrl = configuredService('KEY_STT_SERVICE_URL');
      const token = process.env.KEY_STT_SERVICE_TOKEN;
      if (!serviceUrl || !token) return res.status(503).json({ error: { code: 'LOCAL_STT_UNAVAILABLE', message: 'The local Whisper transcription service is not configured.' } });
      const contentType = req.headers['content-type']?.split(';')[0] || 'audio/webm';
      const response = await fetchImpl(serviceUrl + '/transcribe', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000),
        headers: { 'Content-Type': contentType, Authorization: 'Bearer ' + token },
        body: req.body
      });
      if (!response.ok) return res.status(502).json({ error: { code: 'TRANSCRIPTION_FAILED', message: 'Local Whisper could not transcribe this recording.' } });
      const transcriptBody = await readLimitedResponse(response, MAX_TRANSCRIPTION_RESPONSE_BYTES);
      let data;
      try { data = JSON.parse(transcriptBody.toString('utf8')); }
      catch { return res.status(502).json({ error: { code: 'TRANSCRIPTION_RESPONSE_INVALID', message: 'Local Whisper returned an invalid response.' } }); }
      const text = typeof data.text === 'string' ? data.text.trim().slice(0, 20000) : '';
      if (!text) return res.status(422).json({ error: { code: 'EMPTY_TRANSCRIPT', message: 'No speech was recognized in the recording.' } });
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ transcript: text, language: data.language || null, engine: 'local-whisper', model: data.model || null });
    } catch (error) {
      if (error?.code === 'UPSTREAM_RESPONSE_TOO_LARGE') return res.status(502).json({ error: { code: 'TRANSCRIPTION_RESPONSE_TOO_LARGE', message: 'Local Whisper returned an oversized response.' } });
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return res.status(504).json({ error: { code: 'TRANSCRIPTION_TIMEOUT', message: 'Local transcription timed out.' } });
      return next(error);
    }
  });
  return router;
}
