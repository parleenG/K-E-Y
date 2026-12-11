const RATE_FIELDS = Object.freeze([
  ['inputTokens','input_usd_per_million'],['outputTokens','output_usd_per_million'],
  ['cachedInputTokens','cached_input_usd_per_million'],
  ['cacheCreationInputTokens','cache_creation_usd_per_million'],
  ['reasoningOutputTokens','reasoning_output_usd_per_million']
]);
const validCount=(value)=>Number.isSafeInteger(value)&&value>=0;

export function calculatePricedUsage(usage, rates) {
  if (!usage || !rates || !validCount(usage.inputTokens) || !validCount(usage.outputTokens)) {
    return {status:'unavailable',estimatedCost:null,snapshot:null};
  }
  const cached=usage.cachedInputTokens;
  const cacheCreate=usage.cacheCreationInputTokens;
  const reasoning=usage.reasoningOutputTokens;
  const reasoningIncluded=rates.reasoning_output_included_in_output===true;
  const cachedMustBeZero=rates.cached_input_must_be_zero===true;
  const reasoningAdditive=rates.reasoning_output_additive===true;
  const totalMustReconcile=rates.provider_total_must_equal_usage===true;
  if (reasoningIncluded && reasoningAdditive) return {status:'unavailable',estimatedCost:null,snapshot:null};
  if (totalMustReconcile) {
    const expectedTotal=usage.inputTokens+usage.outputTokens+(reasoningAdditive?(reasoning||0):0);
    if (!validCount(usage.providerTotalTokens) || usage.providerTotalTokens!==expectedTotal) {
      return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'INCONSISTENT_USAGE'};
    }
  }
  if (cachedMustBeZero && (!validCount(cached) || cached !== 0)) {
    return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'UNSUPPORTED_USAGE_CATEGORY'};
  }
  if (reasoningIncluded && reasoning !== null && reasoning !== undefined && !validCount(reasoning)) {
    return {status:'unavailable',estimatedCost:null,snapshot:null};
  }

  for (const [field,value,rate] of [
    ['cachedInputTokens',cached,rates.cached_input_usd_per_million],
    ['cacheCreationInputTokens',cacheCreate,rates.cache_creation_usd_per_million],
    ...(!reasoningIncluded ? [['reasoningOutputTokens',reasoning,rates.reasoning_output_usd_per_million]] : [])
  ]) {
    if (rate !== null && rate !== undefined && (value === null || value === undefined)) {
      return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'UNREPORTED_BILLABLE_CATEGORY'};
    }
    if (value !== null && value !== undefined && !validCount(value)) {
      return {status:'unavailable',estimatedCost:null,snapshot:null};
    }
    if (value !== null && value > 0 && (rate === null || rate === undefined)) {
      return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'UNSUPPORTED_USAGE_CATEGORY'};
    }
  }

  if ((cached||0)>usage.inputTokens || (reasoning||0)>usage.outputTokens) {
    return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'INCONSISTENT_USAGE'};
  }

  const standardInput=usage.inputTokens-(cached||0);
  const standardOutput=usage.outputTokens-(reasoningIncluded || reasoningAdditive ? 0 : (reasoning||0));
  const components={
    input:standardInput*Number(rates.input_usd_per_million)/1_000_000,
    output:standardOutput*Number(rates.output_usd_per_million)/1_000_000,
    cachedInput:(cached||0)*Number(rates.cached_input_usd_per_million||0)/1_000_000,
    cacheCreation:(cacheCreate||0)*Number(rates.cache_creation_usd_per_million||0)/1_000_000,
    reasoningOutput:reasoningIncluded ? 0 : (reasoning||0)*Number(rates.reasoning_output_usd_per_million||0)/1_000_000
  };
  const estimatedCost=Object.values(components).reduce((sum,value)=>sum+value,0);
  if (!Number.isFinite(estimatedCost)) return {status:'unavailable',estimatedCost:null,snapshot:null};
  return {status:'priced',estimatedCost,snapshot:{currency:'USD',rates:{
    inputUsdPerMillion:String(rates.input_usd_per_million),outputUsdPerMillion:String(rates.output_usd_per_million),
    cachedInputUsdPerMillion:rates.cached_input_usd_per_million===null?null:String(rates.cached_input_usd_per_million),
    cacheCreationUsdPerMillion:rates.cache_creation_usd_per_million===null?null:String(rates.cache_creation_usd_per_million),
    reasoningOutputUsdPerMillion:rates.reasoning_output_usd_per_million===null?null:String(rates.reasoning_output_usd_per_million),
    reasoningOutputIncludedInOutput:reasoningIncluded,
    reasoningOutputAdditive:reasoningAdditive,
    providerTotalMustEqualUsage:totalMustReconcile,
    cachedInputMustBeZero:cachedMustBeZero
  },componentsUsd:components}};
}

export async function priceProviderUsageAttempt(db,{provider,modelId,startedAt,usage}) {
  const result=await db.query(
    `SELECT id,currency,input_usd_per_million,output_usd_per_million,
      cached_input_usd_per_million,cache_creation_usd_per_million,reasoning_output_usd_per_million,
      reasoning_output_included_in_output,cached_input_must_be_zero,reasoning_output_additive,
      provider_total_must_equal_usage,input_tokens_min,input_tokens_max,
      effective_from,effective_to,source_url,source_note,verified_at,catalogue_version
     FROM provider_model_pricing
     WHERE provider=$1 AND model_id=$2
       AND effective_from=(
         SELECT MAX(p.effective_from) FROM provider_model_pricing p
         WHERE p.provider=$1 AND p.model_id=$2 AND p.effective_from<=$3
           AND (p.effective_to IS NULL OR p.effective_to>$3)
       )
       AND input_tokens_min<=$4
       AND (input_tokens_max IS NULL OR input_tokens_max>$4)
     ORDER BY input_tokens_min DESC LIMIT 2`,
    [provider,modelId,startedAt,usage?.inputTokens ?? null]
  );
  // Overlapping tier ranges are ambiguous; never pick a rate arbitrarily.
  if(result.rowCount!==1)return {status:'unavailable',rateId:null,currency:null,estimatedCost:null,snapshot:null,pricedAt:null};
  const rate=result.rows[0];
  const calculated=calculatePricedUsage(usage,rate);
  if(calculated.status!=='priced')return {status:'unavailable',rateId:null,currency:null,estimatedCost:null,snapshot:null,pricedAt:null};
  return {status:'priced',rateId:rate.id,currency:rate.currency,estimatedCost:calculated.estimatedCost,
    snapshot:{...calculated.snapshot,provider,modelId,catalogueVersion:rate.catalogue_version,
      inputTokenRange:{minInclusive:Number(rate.input_tokens_min),maxExclusive:rate.input_tokens_max===null?null:Number(rate.input_tokens_max)},
      effectiveFrom:rate.effective_from,effectiveTo:rate.effective_to,sourceUrl:rate.source_url,
      sourceNote:rate.source_note,verifiedAt:rate.verified_at},pricedAt:new Date()};
}
