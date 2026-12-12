export const MAX_PRO_FEATURES = Object.freeze([
  'workspace_analysis',
  'workspace_indexing',
  'watchtower',
  'token_reports',
  'background_monitoring'
]);

export function hasMaxProAccess(record, now = new Date()) {
  if (!record || String(record.plan_code || '').toLowerCase() !== 'pro') return false;
  const status = String(record.subscription_status || '').toLowerCase();
  if (!['active', 'trialing'].includes(status)) return false;
  if (!record.current_period_end) return false;
  const end = new Date(record.current_period_end).getTime();
  if (!Number.isFinite(end) || end <= now.getTime()) return false;
  return true;
}

export function maxSubscriptionPayload(record, {
  now = new Date(),
  priceMinor = null,
  currency = 'USD',
  billingAvailable = false
} = {}) {
  const active = hasMaxProAccess(record, now);
  return {
    subscription: {
      planCode: active ? 'pro' : 'free',
      status: record?.subscription_status || 'inactive',
      hasProAccess: active,
      currentPeriodStart: active ? record.current_period_start || null : null,
      currentPeriodEnd: active ? record.current_period_end || null : null,
      cancelAtPeriodEnd: active ? Boolean(record.cancel_at_period_end) : false
    },
    product: {
      planCode: 'pro',
      priceMinor: Number.isSafeInteger(priceMinor) && priceMinor > 0 ? priceMinor : null,
      currency: /^[A-Z]{3}$/.test(String(currency)) ? String(currency) : 'USD',
      interval: 'month',
      features: MAX_PRO_FEATURES
    },
    billingAvailable: Boolean(billingAvailable)
  };
}

export async function readMaxSubscription(databaseContext, userId) {
  return databaseContext.withUserTransaction(userId, async (db) => {
    const result = await db.query(
      'SELECT plan_code,subscription_status,current_period_start,current_period_end,cancel_at_period_end FROM public.max_subscriptions WHERE user_id=$1 LIMIT 1',
      [userId]
    );
    return result.rows[0] || null;
  });
}
