import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { priceProviderUsageAttempt } from '../src/workers/provider-usage-pricing.js';
import { createProviderUsageLedger } from '../src/workers/provider-usage-ledger.js';

const { Pool } = pg;

test('versioned pricing selects effective rates and preserves finalized historical snapshots', {
  skip: !process.env.DATABASE_URL
}, async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const runId = randomUUID();
  const taskId = randomUUID();
  const providerConnectionId = randomUUID();
  const modelId = 'pricing-integration-' + randomUUID();
  const email = 'pricing-' + userId + '@key-ci.invalid';
  const oldEffectiveFrom = '2025-01-01T00:00:00.000Z';
  const oldEffectiveTo = '2026-06-01T00:00:00.000Z';
  const currentEffectiveFrom = '2026-06-01T00:00:00.000Z';
  const futureEffectiveFrom = new Date(Date.now() + 3_600_000);
  let oldRateId;
  let currentRateId;

  async function insertRate({ effectiveFrom, effectiveTo = null, inputRate, outputRate, version }) {
    const result = await db.query(
      `INSERT INTO provider_model_pricing
        (provider,model_id,input_usd_per_million,output_usd_per_million,
         cached_input_usd_per_million,cache_creation_usd_per_million,reasoning_output_usd_per_million,
         effective_from,effective_to,source_url,source_note,verified_at,catalogue_version)
       VALUES ('openai',$1,$2,$3,NULL,NULL,NULL,$4,$5,
         'https://platform.openai.com/pricing',$6,now(),$7)
       RETURNING id`,
      [modelId,inputRate,outputRate,effectiveFrom,effectiveTo,
        'Synthetic integration-test rate; not a production model price.',version]
    );
    return result.rows[0].id;
  }

  try {
    // Keep this integration test independent of the production catalogue's short
    // verification window. The test owns synthetic rates effective from now.
    const geminiFixtureEffectiveFrom = new Date(Date.now() - 60_000);
    await db.query(
      `INSERT INTO provider_model_pricing (
        provider,model_id,input_usd_per_million,output_usd_per_million,
        cached_input_usd_per_million,cache_creation_usd_per_million,reasoning_output_usd_per_million,
        effective_from,effective_to,source_url,source_note,verified_at,catalogue_version,
        input_tokens_min,input_tokens_max,reasoning_output_included_in_output,cached_input_must_be_zero,
        reasoning_output_additive,provider_total_must_equal_usage
      ) VALUES
        ('gemini','gemini-2.5-pro',1.25,10.00,NULL,NULL,10.00,$1,NULL,
          'https://ai.google.dev/gemini-api/docs/pricing','Synthetic integration-test fixture.',$1,
          'integration-gemini',0,200001,false,true,true,true),
        ('gemini','gemini-2.5-pro',2.50,15.00,NULL,NULL,15.00,$1,NULL,
          'https://ai.google.dev/gemini-api/docs/pricing','Synthetic integration-test fixture.',$1,
          'integration-gemini',200001,NULL,false,true,true,true)`,
      [geminiFixtureEffectiveFrom]
    );

    const geminiLowTier = await priceProviderUsageAttempt(db, {
      provider:'gemini',modelId:'gemini-2.5-pro',startedAt:new Date(),
      usage:{inputTokens:200000,outputTokens:1000,cachedInputTokens:0,cacheCreationInputTokens:null,reasoningOutputTokens:1000,providerTotalTokens:202000}
    });
    assert.equal(geminiLowTier.status,'priced');
    assert.ok(Math.abs(geminiLowTier.estimatedCost-0.27)<1e-12, 'Gemini low-tier estimate was '+geminiLowTier.estimatedCost);
    assert.deepEqual(geminiLowTier.snapshot.inputTokenRange,{minInclusive:0,maxExclusive:200001});
    assert.equal(geminiLowTier.snapshot.rates.reasoningOutputIncludedInOutput,false);
    assert.equal(geminiLowTier.snapshot.rates.reasoningOutputAdditive,true);
    assert.equal(geminiLowTier.snapshot.rates.providerTotalMustEqualUsage,true);
    assert.equal(Number(geminiLowTier.snapshot.rates.reasoningOutputUsdPerMillion),10);

    const geminiHighTier = await priceProviderUsageAttempt(db, {
      provider:'gemini',modelId:'gemini-2.5-pro',startedAt:new Date(),
      usage:{inputTokens:200001,outputTokens:1000,cachedInputTokens:0,cacheCreationInputTokens:null,reasoningOutputTokens:1000,providerTotalTokens:202001}
    });
    assert.equal(geminiHighTier.status,'priced');
    assert.ok(Math.abs(geminiHighTier.estimatedCost-0.5300025)<1e-12, 'Gemini high-tier estimate was '+geminiHighTier.estimatedCost);
    assert.deepEqual(geminiHighTier.snapshot.inputTokenRange,{minInclusive:200001,maxExclusive:null});

    const unverifiedFlashLite = await priceProviderUsageAttempt(db, {
      provider:'gemini',modelId:'gemini-2.5-flash-lite',startedAt:new Date(),
      usage:{inputTokens:1000,outputTokens:1000,cachedInputTokens:0,cacheCreationInputTokens:null,reasoningOutputTokens:0}
    });
    assert.equal(unverifiedFlashLite.status,'unavailable');

    await db.query(
      'INSERT INTO users (id,email,display_name,age_attested_at,age_policy_version) VALUES ($1,$2,$3,now(),$4)',
      [userId,email,'Pricing Integration Test','18-plus-v1']
    );
    await db.query(
      'INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4)',
      [workspaceId,'Pricing Integration Workspace','pricing-'+userId,userId]
    );
    await db.query(
      "INSERT INTO workspace_memberships (workspace_id,user_id,role,status) VALUES ($1,$2,'owner','active')",
      [workspaceId,userId]
    );
    await db.query(
      "INSERT INTO provider_connections (id,workspace_id,owner_user_id,provider,display_name,status,base_url) VALUES ($1,$2,$3,'openai','Pricing Test Provider','needs_reconnect','https://api.openai.com/v1')",
      [providerConnectionId,workspaceId,userId]
    );
    await db.query(
      'INSERT INTO runs (id,workspace_id,created_by,objective) VALUES ($1,$2,$3,$4)',
      [runId,workspaceId,userId,'Versioned pricing integration test']
    );
    await db.query(
      "INSERT INTO run_tasks (id,workspace_id,run_id,task_key,title,assigned_provider_connection_id) VALUES ($1,$2,$3,'pricing-task','Pricing test task',$4)",
      [taskId,workspaceId,runId,providerConnectionId]
    );

    oldRateId = await insertRate({
      effectiveFrom: oldEffectiveFrom,
      effectiveTo: oldEffectiveTo,
      inputRate: 1,
      outputRate: 2,
      version: 'integration-old'
    });
    currentRateId = await insertRate({
      effectiveFrom: currentEffectiveFrom,
      inputRate: 3,
      outputRate: 4,
      version: 'integration-current'
    });

    const beforeBoundary = await priceProviderUsageAttempt(db, {
      provider: 'openai',
      modelId,
      startedAt: '2026-03-01T00:00:00.000Z',
      usage: { inputTokens: 100, outputTokens: 50, cachedInputTokens: null, cacheCreationInputTokens: null, reasoningOutputTokens: null }
    });
    assert.equal(beforeBoundary.status, 'priced');
    assert.equal(beforeBoundary.rateId, oldRateId);

    const afterBoundary = await priceProviderUsageAttempt(db, {
      provider: 'openai',
      modelId,
      startedAt: '2026-07-01T00:00:00.000Z',
      usage: { inputTokens: 100, outputTokens: 50, cachedInputTokens: null, cacheCreationInputTokens: null, reasoningOutputTokens: null }
    });
    assert.equal(afterBoundary.status, 'priced');
    assert.equal(afterBoundary.rateId, currentRateId);

    const ledger = createProviderUsageLedger({
      databaseContext: {
        withWorkspaceTransaction: (_user, _workspace, operation) => operation(db)
      }
    });
    const event = await ledger.beginAttempt({
      userId,workspaceId,runId,taskId,attemptNumber:1,routeIndex:0,
      providerConnectionId,provider:'openai',modelId
    });
    assert.equal(event.outcome, 'started');

    const finalized = await ledger.finishAttempt({
      userId,workspaceId,eventId:event.id,outcome:'succeeded',
      usage:{
        inputTokens:100,outputTokens:50,cachedInputTokens:null,
        cacheCreationInputTokens:null,reasoningOutputTokens:null,providerTotalTokens:150
      },
      httpStatus:200,latencyMs:42
    });
    assert.equal(finalized, true);

    const historicalBefore = await db.query(
      'SELECT pricing_rate_id,estimated_cost,pricing_snapshot FROM provider_usage_events WHERE workspace_id=$1 AND id=$2',
      [workspaceId,event.id]
    );
    assert.equal(historicalBefore.rows[0].pricing_rate_id, currentRateId);
    assert.equal(Number(historicalBefore.rows[0].estimated_cost), 0.0005);
    const originalSnapshot = historicalBefore.rows[0].pricing_snapshot;
    assert.equal(originalSnapshot.catalogueVersion, 'integration-current');

    const futureRateId = await insertRate({
      effectiveFrom: futureEffectiveFrom,
      inputRate: 9,
      outputRate: 12,
      version: 'integration-future'
    });
    const futureLookup = await priceProviderUsageAttempt(db, {
      provider:'openai',
      modelId,
      startedAt:futureEffectiveFrom,
      usage:{inputTokens:100,outputTokens:50,cachedInputTokens:null,cacheCreationInputTokens:null,reasoningOutputTokens:null}
    });
    assert.equal(futureLookup.rateId, futureRateId);

    const historicalAfter = await db.query(
      'SELECT pricing_rate_id,estimated_cost,pricing_snapshot FROM provider_usage_events WHERE workspace_id=$1 AND id=$2',
      [workspaceId,event.id]
    );
    assert.equal(historicalAfter.rows[0].pricing_rate_id, currentRateId);
    assert.equal(Number(historicalAfter.rows[0].estimated_cost), 0.0005);
    assert.deepEqual(historicalAfter.rows[0].pricing_snapshot, originalSnapshot);
  } finally {
    await db.query('DELETE FROM runs WHERE workspace_id=$1', [workspaceId]).catch(() => {});
    await db.query('DELETE FROM provider_connections WHERE id=$1', [providerConnectionId]).catch(() => {});
    await db.query("DELETE FROM provider_model_pricing WHERE provider='gemini' AND model_id='gemini-2.5-pro' AND catalogue_version='integration-gemini'").catch(() => {});
    await db.query('DELETE FROM provider_model_pricing WHERE model_id=$1', [modelId]).catch(() => {});
    await db.query('DELETE FROM workspaces WHERE id=$1', [workspaceId]).catch(() => {});
    await db.query('DELETE FROM users WHERE id=$1', [userId]).catch(() => {});
    await db.end();
  }
});
