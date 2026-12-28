const DEFAULT_SAMPLE_LIMIT=12;
const RATE_LIMIT_COOLDOWN_MS=60_000;

export function buildAgentTelemetry(events=[],{now=Date.now(),maxSamplesPerRoute=DEFAULT_SAMPLE_LIMIT,cooldownMs=RATE_LIMIT_COOLDOWN_MS}={}) {
  const grouped=new Map();
  for(const event of Array.isArray(events)?events:[]) {
    if(!event?.provider_connection_id||!event?.model_id||!['succeeded','failed'].includes(event.outcome)) continue;
    const key=event.provider_connection_id+'::'+event.model_id;
    const rows=grouped.get(key)||[];
    rows.push(event);grouped.set(key,rows);
  }
  return Object.fromEntries([...grouped.entries()].map(([key,rows])=>{
    const samples=rows.sort((a,b)=>(Date.parse(b.started_at)||0)-(Date.parse(a.started_at)||0)).slice(0,Math.max(1,Math.min(50,Number(maxSamplesPerRoute)||DEFAULT_SAMPLE_LIMIT)));
    const successes=samples.filter(row=>row.outcome==='succeeded').length;
    const latency=samples.filter(row=>Number.isFinite(Number(row.latency_ms))&&Number(row.latency_ms)>0);
    const lastRateLimit=samples.find(row=>row.error_code==='PROVIDER_RATE_LIMITED');
    let consecutiveFailures=0;
    for(const sample of samples){if(sample.outcome!=='failed')break;consecutiveFailures++;}
    const lastRateLimitAt=lastRateLimit?Date.parse(lastRateLimit.started_at)||0:0;
    return [key,{
      sampleCount:samples.length,
      successRate:samples.length?successes/samples.length:null,
      averageLatencyMs:latency.length?latency.reduce((sum,row)=>sum+Number(row.latency_ms),0)/latency.length:null,
      consecutiveFailures,
      rateLimited:lastRateLimitAt>0&&now-lastRateLimitAt<cooldownMs
    }];
  }));
}

export function rankSpecialistAgents(agents=[],{
  requiredCapabilities=[],
  routingStrategy='balanced',
  telemetry={},
  now=Date.now(),
  maxFallbacks=3
}={}) {
  const required=new Set((Array.isArray(requiredCapabilities)?requiredCapabilities:[]).map(value=>String(value).toLowerCase()));
  const candidates=[];
  for(const agent of Array.isArray(agents)?agents:[]) {
    if(!agent?.provider_connection_id||!agent?.model_id) continue;
    const matches=(Array.isArray(agent.capability_tags)?agent.capability_tags:[])
      .filter(tag=>required.has(String(tag).toLowerCase())).length;
    if(matches===0) continue;
    const routeTelemetry=telemetry[agent.provider_connection_id+'::'+agent.model_id];
    if(routeTelemetry?.rateLimited) continue;
    let score=matches*100;
    if(routeTelemetry?.sampleCount>=3) {
      score+=Math.round((routeTelemetry.successRate??0.5)*20);
      if(routeTelemetry.consecutiveFailures>=3) score-=20;
      if(Number.isFinite(routeTelemetry.averageLatencyMs)) {
        if(routeTelemetry.averageLatencyMs<=1500) score+=8;
        else if(routeTelemetry.averageLatencyMs<=4000) score+=5;
        else if(routeTelemetry.averageLatencyMs>=20000) score-=8;
      }
    }
    const inputCost=Number(agent.input_usd_per_million);
    const outputCost=Number(agent.output_usd_per_million);
    const knownCost=agent.input_usd_per_million!==null&&agent.input_usd_per_million!==undefined
      &&agent.output_usd_per_million!==null&&agent.output_usd_per_million!==undefined
      &&Number.isFinite(inputCost)&&Number.isFinite(outputCost)&&inputCost>=0&&outputCost>=0;
    if(routingStrategy==='cost'&&knownCost) {
      const unitCost=inputCost+outputCost;
      score+=Math.max(0,15-Math.log10(1+unitCost)*4);
    }
    if(routingStrategy==='quality'&&routeTelemetry?.sampleCount>=3) {
      score+=Math.round((routeTelemetry.successRate??0.5)*15);
    }
    candidates.push({agent,score,capabilityMatches:matches,knownCost,unitCost:knownCost?inputCost+outputCost:null,telemetry:routeTelemetry||null});
  }
  candidates.sort((a,b)=>b.score-a.score||a.agent.id.localeCompare(b.agent.id));
  const selected=candidates[0]||null;
  const fallbacks=[];
  const excluded=new Set(selected?[selected.agent.provider_connection_id]:[]);
  const fallbackLimit=Math.max(0,Math.min(3,Number(maxFallbacks)||0));
  for(const candidate of candidates.slice(1)) {
    const connectionId=candidate.agent.provider_connection_id;
    if(excluded.has(connectionId)) continue;
    fallbacks.push(candidate.agent);
    excluded.add(connectionId);
    if(fallbacks.length>=fallbackLimit) break;
  }
  return {selected, fallbackAgents:fallbacks, candidates};
}


/**
 * Select independent reviewers for an agent team.
 * Prefer different provider connections AND model IDs; relax one dimension only
 * when the configured pool cannot supply enough distinct reviewers.
 */
export function selectDiverseAgentsByRole(agents=[],{
  role='critic',
  telemetry={},
  limit=3
}={}) {
  const normalizedRole=String(role).trim().toLowerCase().replace(/[ _-]+/g,'');
  const candidates=(Array.isArray(agents)?agents:[])
    .filter(agent=>agent?.provider_connection_id&&agent?.model_id
      &&String(agent.role||'').trim().toLowerCase().replace(/[ _-]+/g,'')===normalizedRole)
    .map(agent=>{
      const route=telemetry[agent.provider_connection_id+'::'+agent.model_id]||null;
      if(route?.rateLimited) return null;
      const samples=Number(route?.sampleCount)||0;
      const reliability=samples>=3?Math.round((Number(route.successRate)||0)*100)-(Number(route.consecutiveFailures)||0)*15:0;
      const latency=Number(route?.averageLatencyMs);
      const latencyBonus=Number.isFinite(latency)&&latency>0?Math.max(-15,Math.min(10,Math.round((4000-latency)/400))):0;
      return {agent,score:reliability+latencyBonus};
    })
    .filter(Boolean)
    .sort((a,b)=>b.score-a.score||String(a.agent.id).localeCompare(String(b.agent.id)));
  const selected=[];
  const usedProviders=new Set();
  const usedModels=new Set();
  const usedRoutes=new Set();
  const max=Math.max(0,Math.min(3,Number(limit)||0));
  const addPass=(requireDistinctProvider,requireDistinctModel)=>{
    for(const candidate of candidates) {
      if(selected.length>=max) break;
      const {agent}=candidate;
      const routeKey=agent.provider_connection_id+'::'+agent.model_id;
      if(usedRoutes.has(routeKey)) continue;
      if(requireDistinctProvider&&usedProviders.has(agent.provider_connection_id)) continue;
      if(requireDistinctModel&&usedModels.has(agent.model_id)) continue;
      selected.push(agent);
      usedRoutes.add(routeKey);
      usedProviders.add(agent.provider_connection_id);
      usedModels.add(agent.model_id);
    }
  };
  addPass(true,true);
  if(selected.length<max) addPass(false,true);
  if(selected.length<max) addPass(true,false);
  return selected;
}


/**
 * Compose the non-critic core of an agent team using route health.
 * Prefer independent providers and models across roles, relaxing diversity
 * only when the configured role pools cannot satisfy the stronger constraint.
 */
export function selectAgentTeamRoles(agents=[],{
  roles=['planner','executor','synthesizer','arbiter'],
  telemetry={}
}={}) {
  const normalize=value=>String(value||'').trim().toLowerCase().replace(/[ _-]+/g,'');
  const requested=[...new Set((Array.isArray(roles)?roles:[]).map(normalize).filter(Boolean))];
  const pools=new Map();
  for(const role of requested) {
    const candidates=(Array.isArray(agents)?agents:[])
      .filter(agent=>agent?.provider_connection_id&&agent?.model_id&&normalize(agent.role)===role)
      .map(agent=>{
        const route=telemetry[agent.provider_connection_id+'::'+agent.model_id]||null;
        if(route?.rateLimited) return null;
        const samples=Number(route?.sampleCount)||0;
        const reliability=samples>=3
          ?Math.round((Number(route.successRate)||0)*100)-(Number(route.consecutiveFailures)||0)*15
          :0;
        const latency=Number(route?.averageLatencyMs);
        const latencyBonus=Number.isFinite(latency)&&latency>0
          ?Math.max(-15,Math.min(10,Math.round((4000-latency)/400)))
          :0;
        return {agent,score:reliability+latencyBonus};
      })
      .filter(Boolean)
      .sort((a,b)=>b.score-a.score||String(a.agent.id).localeCompare(String(b.agent.id)));
    pools.set(role,candidates);
  }
  const selected={};
  const usedProviders=new Set(),usedModels=new Set(),usedRoutes=new Set();
  const passes=[
    {provider:true,model:true},
    {provider:false,model:true},
    {provider:true,model:false},
    {provider:false,model:false}
  ];
  for(const pass of passes) {
    for(const role of requested) {
      if(selected[role]) continue;
      const candidate=(pools.get(role)||[]).find(({agent})=>{
        const route=agent.provider_connection_id+'::'+agent.model_id;
        return !usedRoutes.has(route)
          &&(!pass.provider||!usedProviders.has(agent.provider_connection_id))
          &&(!pass.model||!usedModels.has(agent.model_id));
      });
      if(!candidate) continue;
      const {agent}=candidate;
      selected[role]=agent;
      usedProviders.add(agent.provider_connection_id);
      usedModels.add(agent.model_id);
      usedRoutes.add(agent.provider_connection_id+'::'+agent.model_id);
    }
  }
  return Object.fromEntries(requested.map(role=>[role,selected[role]||null]));
}
