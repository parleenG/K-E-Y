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
  for (const [field,value,rate] of [
    ['cachedInputTokens',cached,rates.cached_input_usd_per_million],
    ['cacheCreationInputTokens',cacheCreate,rates.cache_creation_usd_per_million],
    ['reasoningOutputTokens',reasoning,rates.reasoning_output_usd_per_million]
  ]) {
    if (rate !== null && rate !== undefined && (value === null || value === undefined)) return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'UNREPORTED_BILLABLE_CATEGORY'};
    if (value !== null && value !== undefined && rate === null) return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'UNSUPPORTED_USAGE_CATEGORY'};
    if (value !== null && value !== undefined && !validCount(value)) return {status:'unavailable',estimatedCost:null,snapshot:null};
  }
  if ((cached||0)>usage.inputTokens || (reasoning||0)>usage.outputTokens) return {status:'unavailable',estimatedCost:null,snapshot:null,reason:'INCONSISTENT_USAGE'};
  const standardInput=usage.inputTokens-(cached||0);
  const standardOutput=usage.outputTokens-(reasoning||0);
  const components={
    input:standardInput*Number(rates.input_usd_per_million)/1_000_000,
    output:standardOutput*Number(rates.output_usd_per_million)/1_000_000,
    cachedInput:(cached||0)*Number(rates.cached_input_usd_per_million||0)/1_000_000,
    cacheCreation:(cacheCreate||0)*Number(rates.cache_creation_usd_per_million||0)/1_000_000,
    reasoningOutput:(reasoning||0)*Number(rates.reasoning_output_usd_per_million||0)/1_000_000
  };
  const estimatedCost=Object.values(components).reduce((sum,value)=>sum+value,0);
  if (!Number.isFinite(estimatedCost)) return {status:'unavailable',estimatedCost:null,snapshot:null};
  return {status:'priced',estimatedCost,snapshot:{currency:'USD',rates:{
    inputUsdPerMillion:String(rates.input_usd_per_million),outputUsdPerMillion:String(rates.output_usd_per_million),
    cachedInputUsdPerMillion:rates.cached_input_usd_per_million===null?null:String(rates.cached_input_usd_per_million),
    cacheCreationUsdPerMillion:rates.cache_creation_usd_per_million===null?null:String(rates.cache_creation_usd_per_million),
    reasoningOutputUsdPerMillion:rates.reasoning_output_usd_per_million===null?null:String(rates.reasoning_output_usd_per_million)
  },componentsUsd:components}};
}

export async function priceProviderUsageAttempt(db,{provider,modelId,startedAt,usage}) {
  const result=await db.query(
    `SELECT id,currency,input_usd_per_million,output_usd_per_million,
      cached_input_usd_per_million,cache_creation_usd_per_million,reasoning_output_usd_per_million,
      effective_from,effective_to,source_url,source_note,verified_at,catalogue_version
     FROM provider_model_pricing
     WHERE provider=$1 AND model_id=$2 AND effective_from<=$3
       AND (effective_to IS NULL OR effective_to>$3)
     ORDER BY effective_from DESC LIMIT 1`,[provider,modelId,startedAt]
  );
  if(result.rowCount!==1)return {status:'unavailable',rateId:null,currency:null,estimatedCost:null,snapshot:null,pricedAt:null};
  const rate=result.rows[0];
  const calculated=calculatePricedUsage(usage,rate);
  if(calculated.status!=='priced')return {status:'unavailable',rateId:null,currency:null,estimatedCost:null,snapshot:null,pricedAt:null};
  return {status:'priced',rateId:rate.id,currency:rate.currency,estimatedCost:calculated.estimatedCost,
    snapshot:{...calculated.snapshot,provider,modelId,catalogueVersion:rate.catalogue_version,
      effectiveFrom:rate.effective_from,effectiveTo:rate.effective_to,sourceUrl:rate.source_url,
      sourceNote:rate.source_note,verifiedAt:rate.verified_at},pricedAt:new Date()};
}
