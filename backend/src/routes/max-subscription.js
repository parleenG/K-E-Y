import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction } from '../db/pool.js';
import { maxSubscriptionPayload, readMaxSubscription } from '../max/subscription.js';

function apiError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function createMaxSubscriptionRouter({
  production = false,
  webOrigin = 'http://localhost:5173',
  databaseContext = { withUserTransaction },
  billingProvider = null,
  priceMinor = /^\d+$/.test(String(process.env.KEY_MAX_PRO_PRICE_MINOR || '')) ? Number(process.env.KEY_MAX_PRO_PRICE_MINOR) : null,
  currency = String(process.env.KEY_MAX_PRO_CURRENCY || '').toUpperCase()
} = {}) {
  const router = Router();
  const authenticate = createAuthMiddleware({ production, databaseContext });

  function checkOrigin(req) {
    const origin = req.get('origin');
    if ((production && !origin) || (origin && origin !== webOrigin)) {
      throw apiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
  }

  router.get('/', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    const record = await readMaxSubscription(databaseContext, req.auth.userId);
    const payload = maxSubscriptionPayload(record, {
      priceMinor,
      currency,
      billingAvailable: typeof billingProvider?.createCheckoutSession === 'function' && Number.isSafeInteger(priceMinor) && priceMinor > 0 && /^[A-Z]{3}$/.test(currency)
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  }));

  router.post('/checkout', authenticate, asyncRoute(async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    checkOrigin(req);
    if (typeof billingProvider?.createCheckoutSession !== 'function' || !Number.isSafeInteger(priceMinor) || priceMinor <= 0 || !/^[A-Z]{3}$/.test(currency)) {
      return res.status(503).json({
        error: {
          code: 'MAX_BILLING_NOT_CONFIGURED',
          message: 'MAX Pro checkout is not configured yet. No payment has been taken.'
        }
      });
    }
    const record = await readMaxSubscription(databaseContext, req.auth.userId);
    const current = maxSubscriptionPayload(record, { priceMinor, currency });
    if (current.subscription.hasProAccess) {
      return res.status(409).json({ error: { code: 'MAX_PRO_ALREADY_ACTIVE', message: 'MAX Pro is already active on this account.' } });
    }
    const session = await billingProvider.createCheckoutSession({
      userId: req.auth.userId,
      planCode: 'pro',
      amountMinor: current.product.priceMinor,
      currency: current.product.currency,
      interval: 'month',
      successUrl: new URL('/?maxBilling=success', webOrigin).toString(),
      cancelUrl: new URL('/?maxBilling=cancelled', webOrigin).toString()
    });
    if (typeof session?.url !== 'string' || !/^https:\/\//i.test(session.url)) {
      throw apiError(502, 'MAX_CHECKOUT_SESSION_INVALID', 'The billing provider did not return a secure checkout URL.');
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ checkoutUrl: session.url });
  }));

  return router;
}
