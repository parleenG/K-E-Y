import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderUsageLedger, normalizeProviderUsage } from '../src/workers/provider-usage-ledger.js';

test('OpenAI-compatible usage normalization keeps cached and reasoning categories separate', () => {
  assert.deepEqual(normalizeProviderUsage('openai', {
    usage: {
      prompt_tokens: 120,
      completion_tokens: 35,
      total_tokens: 155,
      prompt_tokens_details: { cached_tokens: 80 },
      completion_tokens_details: { reasoning_tokens: 12 }
    }
  }), {
    inputTokens: 120,
    outputTokens: 35,
    cachedInputTokens: 80,
    cacheCreationInputTokens: null,
    reasoningOutputTokens: 12,
    providerTotalTokens: 155,
    usageStatus: 'reported'
  });
});

test('Anthropic and Gemini provider-specific billable categories are normalized', () => {
  assert.deepEqual(normalizeProviderUsage('anthropic', {
    usage: { input_tokens: 20, output_tokens: 8, cache_read_input_tokens: 12, cache_creation_input_tokens: 4 }
  }), {
    inputTokens: 20,
    outputTokens: 8,
    cachedInputTokens: 12,
    cacheCreationInputTokens: 4,
    reasoningOutputTokens: null,
    providerTotalTokens: null,
    usageStatus: 'reported'
  });
  assert.deepEqual(normalizeProviderUsage('gemini', {
    usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 10, cachedContentTokenCount: 6, thoughtsTokenCount: 3, totalTokenCount: 43 }
  }), {
    inputTokens: 30,
    outputTokens: 10,
    cachedInputTokens: 6,
    cacheCreationInputTokens: null,
    reasoningOutputTokens: 3,
    providerTotalTokens: 43,
    usageStatus: 'reported'
  });
});

test('Gemini usage with no explicit cached content records zero cached input', () => {
  const usage = normalizeProviderUsage('gemini', {
    usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 10, thoughtsTokenCount: 0, totalTokenCount: 40 }
  });
  assert.equal(usage.cachedInputTokens, 0);
  assert.equal(usage.reasoningOutputTokens, 0);
  assert.equal(usage.usageStatus, 'reported');
  const invalid = normalizeProviderUsage('gemini', {
    usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 10, cachedContentTokenCount: -1, thoughtsTokenCount: -1, totalTokenCount: 40 }
  });
  assert.equal(invalid.cachedInputTokens, null);
  assert.equal(invalid.reasoningOutputTokens, null);
});

test('Gemini usage metadata without primary counters remains missing or partial', () => {
  assert.equal(normalizeProviderUsage('gemini', { usageMetadata: {} }).usageStatus, 'missing');
  assert.equal(normalizeProviderUsage('gemini', { usageMetadata: { promptTokenCount: 12 } }).usageStatus, 'partial');
});

test('missing, partial, and genuine zero usage remain distinct', () => {
  assert.equal(normalizeProviderUsage('openai', {}).usageStatus, 'missing');
  assert.equal(normalizeProviderUsage('openai', { usage: { prompt_tokens: 0 } }).usageStatus, 'partial');
  assert.equal(normalizeProviderUsage('openai', { usage: { prompt_tokens: 0, completion_tokens: 0 } }).usageStatus, 'reported');
  assert.equal(normalizeProviderUsage('openai', { usage: { prompt_tokens: -1, completion_tokens: 4 } }).inputTokens, null);
});

test('usage ledger creates idempotent provider attempts and finalizes once', async () => {
  const events = new Map();
  const context = {
    async withWorkspaceTransaction(_userId, _workspaceId, operation) {
      return operation({
        async query(sql, params) {
          if (sql.includes('INSERT INTO provider_usage_events')) {
            const key = params.slice(0, 0).join(':') || [params[0],params[2],params[3],params[4],params[5]].join(':');
            if (events.has(key)) return { rowCount: 0, rows: [] };
            const row = { id: 'event-1', outcome: 'started', key, params };
            events.set(key, row);
            return { rowCount: 1, rows: [{ id: row.id, outcome: row.outcome }] };
          }
          if (sql.includes('SELECT id,outcome FROM provider_usage_events')) {
            const key = [params[0],params[1],params[2],params[3],params[4]].join(':');
            const row = events.get(key);
            return { rowCount: row ? 1 : 0, rows: row ? [{ id: row.id, outcome: row.outcome }] : [] };
          }
          if (sql.includes('SELECT provider,model_id,started_at FROM provider_usage_events')) {
            return { rowCount: 1, rows: [{ provider: 'openai', model_id: 'gpt-test', started_at: new Date() }] };
          }
          if (sql.includes('FROM provider_model_pricing')) return { rowCount: 0, rows: [] };
          if (sql.includes('UPDATE provider_usage_events')) {
            const row = [...events.values()].find((item) => item.id === params[1]);
            if (!row || row.outcome !== 'started') return { rowCount: 0, rows: [] };
            row.outcome = params[2];
            row.usageStatus = params[3];
            row.usage = params.slice(4,10);
            row.httpStatus = params[10];
            row.latencyMs = params[11];
            row.errorCode = params[12];
            return { rowCount: 1, rows: [{ id: row.id }] };
          }
          if (sql.includes('SELECT outcome FROM provider_usage_events')) {
            const row = [...events.values()].find((item) => item.id === params[1]);
            return { rowCount: row ? 1 : 0, rows: row ? [{ outcome: row.outcome }] : [] };
          }
          throw new Error('Unexpected SQL in usage-ledger test: ' + sql);
        }
      });
    }
  };
  const ledger = createProviderUsageLedger({ databaseContext: context });
  const identity = {
    userId: 'user-1', workspaceId: 'workspace-1', runId: 'run-1', taskId: 'task-1',
    attemptNumber: 1, callIndex: 0, routeIndex: 0, providerConnectionId: 'provider-1', provider: 'openai', modelId: 'gpt-test'
  };
  const first = await ledger.beginAttempt(identity);
  const duplicate = await ledger.beginAttempt(identity);
  assert.equal(first.id, 'event-1');
  assert.equal(duplicate.id, 'event-1');
  assert.equal(duplicate.reused, true);

  const usage = normalizeProviderUsage('openai', { usage: { prompt_tokens: 0, completion_tokens: 0 } });
  assert.equal(await ledger.finishAttempt({
    userId: 'user-1', workspaceId: 'workspace-1', eventId: first.id,
    outcome: 'succeeded', usage, httpStatus: 200, latencyMs: 17
  }), true);
  assert.equal(await ledger.finishAttempt({
    userId: 'user-1', workspaceId: 'workspace-1', eventId: first.id,
    outcome: 'succeeded', usage, httpStatus: 200, latencyMs: 17
  }), false);
  assert.equal([...events.values()][0].outcome, 'succeeded');
  assert.equal([...events.values()][0].usageStatus, 'reported');
});

test('usage ledger supports bounded compound-team call indexes', async () => {
  const ledger = createProviderUsageLedger({
    databaseContext: {
      async withWorkspaceTransaction(_userId, _workspaceId, operation) {
        return operation({ async query() { return { rowCount: 1, rows: [{ id: 'event-63', outcome: 'started' }] }; } });
      }
    }
  });
  const identity = {
    userId: 'user-1', workspaceId: 'workspace-1', runId: 'run-1', taskId: 'task-1',
    attemptNumber: 1, providerConnectionId: 'provider-1', provider: 'openai', modelId: 'gpt-test'
  };
  const result = await ledger.beginAttempt({ ...identity, callIndex: 15, routeIndex: 0 });
  assert.equal(result.id, 'event-63');
  await assert.rejects(() => ledger.beginAttempt({ ...identity, callIndex: 16, routeIndex: 0 }), /callIndex must be between 0 and 15/);
});
