import { priceProviderUsageAttempt } from './provider-usage-pricing.js';

const TOKEN_FIELDS = Object.freeze([
  'inputTokens',
  'outputTokens',
  'cachedInputTokens',
  'cacheCreationInputTokens',
  'reasoningOutputTokens',
  'providerTotalTokens'
]);

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function normalizeProviderUsage(provider, data) {
  const usage = provider === 'gemini' ? data?.usageMetadata : data?.usage;
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
    return { ...Object.fromEntries(TOKEN_FIELDS.map((field) => [field, null])), usageStatus: 'missing' };
  }

  const normalized = provider === 'gemini'
    ? {
        inputTokens: tokenCount(usage.promptTokenCount),
        outputTokens: tokenCount(usage.candidatesTokenCount),
        // This adapter sends inline content and never sets Gemini's cachedContent field.
        // An omitted cachedContentTokenCount therefore means no cached input on this request path.
        cachedInputTokens: usage.cachedContentTokenCount === null || usage.cachedContentTokenCount === undefined
          ? 0
          : tokenCount(usage.cachedContentTokenCount),
        cacheCreationInputTokens: null,
        // Google documents omitted thoughtsTokenCount as no thinking tokens for the response.
        reasoningOutputTokens: usage.thoughtsTokenCount === null || usage.thoughtsTokenCount === undefined
          ? 0
          : tokenCount(usage.thoughtsTokenCount),
        providerTotalTokens: tokenCount(usage.totalTokenCount)
      }
    : provider === 'anthropic'
      ? {
          inputTokens: tokenCount(usage.input_tokens),
          outputTokens: tokenCount(usage.output_tokens),
          cachedInputTokens: tokenCount(usage.cache_read_input_tokens),
          cacheCreationInputTokens: tokenCount(usage.cache_creation_input_tokens),
          reasoningOutputTokens: null,
          providerTotalTokens: null
        }
      : {
          inputTokens: tokenCount(usage.prompt_tokens),
          outputTokens: tokenCount(usage.completion_tokens),
          cachedInputTokens: tokenCount(usage.prompt_tokens_details?.cached_tokens),
          cacheCreationInputTokens: null,
          reasoningOutputTokens: tokenCount(usage.completion_tokens_details?.reasoning_tokens),
          providerTotalTokens: tokenCount(usage.total_tokens)
        };

  const hasPrimary = normalized.inputTokens !== null && normalized.outputTokens !== null;
  if (provider === 'gemini' && !hasPrimary) {
    if (usage.cachedContentTokenCount === null || usage.cachedContentTokenCount === undefined) normalized.cachedInputTokens = null;
    if (usage.thoughtsTokenCount === null || usage.thoughtsTokenCount === undefined) normalized.reasoningOutputTokens = null;
  }
  const hasAny = TOKEN_FIELDS.some((field) => normalized[field] !== null);
  return { ...normalized, usageStatus: hasPrimary ? 'reported' : hasAny ? 'partial' : 'missing' };
}

function safeCode(value) {
  return typeof value === 'string' && /^[A-Z0-9_]{1,64}$/.test(value) ? value : null;
}

export function createProviderUsageLedger({ databaseContext } = {}) {
  if (!databaseContext || typeof databaseContext.withWorkspaceTransaction !== 'function') {
    throw new TypeError('A workspace-scoped database context is required.');
  }

  return {
    async beginAttempt({
      userId, workspaceId, runId, taskId, attemptNumber, callIndex = 0, routeIndex,
      providerConnectionId, provider, modelId
    }) {
      if (!Number.isInteger(attemptNumber) || attemptNumber < 1) throw new TypeError('attemptNumber must be a positive integer.');
      if (!Number.isInteger(routeIndex) || routeIndex < 0 || routeIndex > 3) throw new TypeError('routeIndex must be between 0 and 3.');
      if (!Number.isInteger(callIndex) || callIndex < 0 || callIndex > 15) throw new TypeError('callIndex must be between 0 and 15.');
      return databaseContext.withWorkspaceTransaction(userId, workspaceId, async (db) => {
        const inserted = await db.query(
          `INSERT INTO provider_usage_events
            (workspace_id,run_id,task_id,attempt_number,call_index,route_index,provider_connection_id,provider,model_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (workspace_id,task_id,attempt_number,call_index,route_index) DO NOTHING
           RETURNING id,outcome`,
          [workspaceId,runId,taskId,attemptNumber,callIndex,routeIndex,providerConnectionId,provider,modelId]
        );
        if (inserted.rowCount === 1) return inserted.rows[0];
        const existing = await db.query(
          `SELECT id,outcome FROM provider_usage_events
           WHERE workspace_id=$1 AND task_id=$2 AND attempt_number=$3 AND call_index=$4 AND route_index=$5 LIMIT 1`,
          [workspaceId,taskId,attemptNumber,callIndex,routeIndex]
        );
        if (existing.rowCount !== 1) throw new Error('Provider usage attempt could not be recovered after an idempotent insert.');
        return { ...existing.rows[0], reused: true };
      });
    },

    async finishAttempt({
      userId, workspaceId, eventId, outcome, usage, httpStatus, latencyMs, errorCode
    }) {
      if (!['succeeded','failed','unknown'].includes(outcome)) throw new TypeError('Invalid provider usage outcome.');
      const counts = Object.fromEntries(TOKEN_FIELDS.map((field) => [field, tokenCount(usage?.[field])]));
      const hasPrimary = counts.inputTokens !== null && counts.outputTokens !== null;
      const hasAny = TOKEN_FIELDS.some((field) => counts[field] !== null);
      const usageStatus = hasPrimary ? 'reported' : hasAny ? 'partial' : 'missing';
      const status = Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null;
      const latency = Number.isSafeInteger(latencyMs) && latencyMs >= 0 ? latencyMs : null;
      return databaseContext.withWorkspaceTransaction(userId, workspaceId, async (db) => {
        const attempt = await db.query(
          'SELECT provider,model_id,started_at FROM provider_usage_events WHERE workspace_id=$1 AND id=$2 AND outcome=\'started\' LIMIT 1',
          [workspaceId,eventId]
        );
        if (attempt.rowCount !== 1) {
          const existing = await db.query('SELECT outcome FROM provider_usage_events WHERE workspace_id=$1 AND id=$2 LIMIT 1',[workspaceId,eventId]);
          if (existing.rowCount !== 1) throw new Error('Provider usage attempt disappeared before it could be finalized.');
          return false;
        }
        const pricing = outcome === 'succeeded'
          ? await priceProviderUsageAttempt(db,{provider:attempt.rows[0].provider,modelId:attempt.rows[0].model_id,startedAt:attempt.rows[0].started_at,usage:counts})
          : {status:'unavailable',rateId:null,currency:null,estimatedCost:null,snapshot:null,pricedAt:null};
        const updated = await db.query(
          `UPDATE provider_usage_events SET
             outcome=$3,usage_status=$4,input_tokens=$5,output_tokens=$6,
             cached_input_tokens=$7,cache_creation_input_tokens=$8,
             reasoning_output_tokens=$9,provider_total_tokens=$10,
             http_status=$11,latency_ms=$12,error_code=$13,
             pricing_status=$14,pricing_rate_id=$15,pricing_currency=$16,
             estimated_cost=$17,pricing_snapshot=$18,priced_at=$19,
             response_received_at=CASE WHEN $11::smallint IS NULL THEN response_received_at ELSE COALESCE(response_received_at,now()) END,
             completed_at=COALESCE(completed_at,now())
           WHERE workspace_id=$1 AND id=$2 AND outcome='started'
           RETURNING id`,
          [workspaceId,eventId,outcome,usageStatus,counts.inputTokens,counts.outputTokens,
            counts.cachedInputTokens,counts.cacheCreationInputTokens,counts.reasoningOutputTokens,
            counts.providerTotalTokens,status,latency,safeCode(errorCode),pricing.status,pricing.rateId,
            pricing.currency,pricing.estimatedCost,pricing.snapshot,pricing.pricedAt]
        );
        if (updated.rowCount === 1) return true;
        const existing = await db.query(
          'SELECT outcome FROM provider_usage_events WHERE workspace_id=$1 AND id=$2 LIMIT 1',
          [workspaceId,eventId]
        );
        if (existing.rowCount !== 1) throw new Error('Provider usage attempt disappeared before it could be finalized.');
        return false;
      });
    }
  };
}
