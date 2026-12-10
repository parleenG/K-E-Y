import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';

const app = express();
const port = Number(process.env.API_PORT || 4000);
const host = process.env.API_HOST || '127.0.0.1';
const allowedOrigin = process.env.WEB_ORIGIN || 'http://localhost:5173';
const isProduction = process.env.NODE_ENV === 'production';

function isLoopbackAddress(address = '') {
  return address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1';
}

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === allowedOrigin) return callback(null, true);
    const error = new Error('Origin is not allowed by CORS policy');
    error.status = 403;
    return callback(error);
  },
  credentials: true
}));

// BYOK credentials are accepted only over TLS in production. Local HTTP is
// permitted solely for loopback development connections. Never log or echo
// this header; responses carrying credentials are explicitly non-cacheable.
app.use((req, res, next) => {
  if (req.headers['x-byok-key'] !== undefined) {
    res.setHeader('Cache-Control', 'no-store');
    const localDevelopment = !isProduction && isLoopbackAddress(req.socket.remoteAddress);
    if (!req.secure && !localDevelopment) {
      return res.status(426).json({
        error: {
          code: 'HTTPS_REQUIRED',
          message: 'Provider credentials may only be sent over HTTPS.'
        },
        requestId: req.requestId
      });
    }
  }
  return next();
});

app.use(express.json({ limit: '1mb' }));
app.use(rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'key-api' });
});

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'key-api',
    version: '0.1.0',
    checks: { process: 'ok' },
    dependencies: { database: 'not_configured' }
  });
});

app.use('/api', (_req, res) => {
  res.status(501).json({
    error: {
      code: 'NOT_IMPLEMENTED',
      message: 'This API capability has not been implemented yet.'
    }
  });
});

app.use((error, req, res, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;
  const code = status === 403
    ? 'ORIGIN_NOT_ALLOWED'
    : status === 413
      ? 'PAYLOAD_TOO_LARGE'
      : status === 400
        ? 'INVALID_REQUEST'
        : 'INTERNAL_ERROR';

  // Deliberately do not log raw error messages, request headers, or bodies:
  // upstream/provider errors can accidentally contain credentials.
  if (status >= 500) {
    console.error('[key-api] request failed', { requestId: req.requestId, status });
  }

  res.status(status).json({
    error: {
      code,
      message: status >= 500
        ? 'An unexpected server error occurred.'
        : 'The request could not be processed.'
    },
    requestId: req.requestId
  });
});

app.listen(port, host, () => {
  console.log(`KEY API listening on http://${host}:${port}`);
});
