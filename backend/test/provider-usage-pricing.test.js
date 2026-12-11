import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePricedUsage, priceProviderUsageAttempt } from '../src/workers/provider-usage-pricing.js';
const base={input_usd_per_million:2,output_usd_per_million:8,cached_input_usd_per_million:null,cache_creation_usd_per_million:null,reasoning_output_usd_per_million:null};

test('missing rate or primary usage never becomes zero cost',()=>{
  assert.equal(calculatePricedUsage({inputTokens:10,outputTokens:5},null).estimatedCost,null);
  assert.equal(calculatePricedUsage({inputTokens:null,outputTokens:5},base).status,'unavailable');
});
test('explicit zero rates remain valid and distinct from absent catalogue rows',()=>{
  const result=calculatePricedUsage({inputTokens:0,outputTokens:0},{...base,input_usd_per_million:0,output_usd_per_million:0});
  assert.equal(result.status,'priced');assert.equal(result.estimatedCost,0);
});
test('cached input and reasoning output use separate rates without double counting',()=>{
  const result=calculatePricedUsage({inputTokens:100,outputTokens:50,cachedInputTokens:20,reasoningOutputTokens:10},{...base,cached_input_usd_per_million:0.5,reasoning_output_usd_per_million:12});
  assert.equal(result.status,'priced');
  assert.ok(Math.abs(result.estimatedCost-0.00061)<1e-12);
});
test('unsupported reported usage categories make the estimate unavailable',()=>{
  const result=calculatePricedUsage({inputTokens:100,outputTokens:50,cacheCreationInputTokens:5},base);
  assert.equal(result.status,'unavailable');assert.equal(result.estimatedCost,null);
});
test('inconsistent subcategory totals are not priced',()=>{
  assert.equal(calculatePricedUsage({inputTokens:10,outputTokens:5,cachedInputTokens:11},base).status,'unavailable');
});

test('unreported billable categories keep the full estimate unavailable',()=>{
  const result=calculatePricedUsage({inputTokens:100,outputTokens:50,cachedInputTokens:null},{...base,cached_input_usd_per_million:0.5});
  assert.equal(result.status,'unavailable');
  assert.equal(result.estimatedCost,null);
});

test('zero usage in an unsupported category does not block an otherwise complete estimate',()=>{
  const result=calculatePricedUsage({
    inputTokens:100,outputTokens:50,cachedInputTokens:0,
    cacheCreationInputTokens:0,reasoningOutputTokens:null
  },base);
  assert.equal(result.status,'priced');
  assert.ok(Math.abs(result.estimatedCost-0.0006)<1e-12);
  assert.equal(calculatePricedUsage({
    inputTokens:100,outputTokens:50,cachedInputTokens:1
  },base).status,'unavailable');
});

test('provider-reported reasoning tokens already included in output are not double counted',()=>{
  const result=calculatePricedUsage({
    inputTokens:100,outputTokens:50,reasoningOutputTokens:10
  },{
    ...base,
    reasoning_output_included_in_output:true
  });
  assert.equal(result.status,'priced');
  assert.ok(Math.abs(result.estimatedCost-0.0006)<1e-12);
  assert.equal(result.snapshot.rates.reasoningOutputIncludedInOutput,true);
  assert.equal(result.snapshot.componentsUsd.reasoningOutput,0);
});

test('ambiguous overlapping pricing tiers fail closed', async () => {
  const db = {
    async query() {
      return { rowCount: 2, rows: [{}, {}] };
    }
  };
  const result = await priceProviderUsageAttempt(db, {
    provider:'gemini',modelId:'ambiguous-test',startedAt:new Date(),
    usage:{inputTokens:100,outputTokens:10}
  });
  assert.equal(result.status,'unavailable');
  assert.equal(result.estimatedCost,null);
});

test('Gemini rates require a reported zero for unsupported cached-input billing', () => {
  const rates = {
    ...base,
    cached_input_must_be_zero:true,
    reasoning_output_included_in_output:true
  };
  assert.equal(calculatePricedUsage({
    inputTokens:100,outputTokens:50,cachedInputTokens:0
  },rates).status,'priced');
  assert.equal(calculatePricedUsage({
    inputTokens:100,outputTokens:50,cachedInputTokens:null
  },rates).status,'unavailable');
  assert.equal(calculatePricedUsage({
    inputTokens:100,outputTokens:50,cachedInputTokens:1
  },rates).status,'unavailable');
});

test('additive reasoning tokens are priced in addition to candidate output tokens', () => {
  const result = calculatePricedUsage({
    inputTokens:100,outputTokens:50,reasoningOutputTokens:70,providerTotalTokens:220
  },{
    ...base,
    reasoning_output_usd_per_million:8,
    reasoning_output_additive:true,
    provider_total_must_equal_usage:true
  });
  assert.equal(result.status,'priced');
  assert.ok(Math.abs(result.estimatedCost-0.00116)<1e-12);
  assert.equal(result.snapshot.rates.reasoningOutputAdditive,true);
});

test('Gemini pricing rejects a mismatched provider total token count', () => {
  const result = calculatePricedUsage({
    inputTokens:100,outputTokens:50,reasoningOutputTokens:10,providerTotalTokens:161
  },{
    ...base,
    reasoning_output_usd_per_million:8,
    reasoning_output_additive:true,
    provider_total_must_equal_usage:true
  });
  assert.equal(result.status,'unavailable');
  assert.equal(result.reason,'INCONSISTENT_USAGE');
});
