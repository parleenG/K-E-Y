const WORDS=/[\\p{L}\\p{N}_]{3,}/gu;
const STOP_WORDS=new Set(['about','after','also','and','are','because','been','before','being','between','both','could','does','each','from','have','into','more','most','must','only','other','over','same','should','some','such','than','that','their','them','then','there','these','they','this','those','through','under','using','very','was','were','what','when','where','which','while','with','would','your']);
const TIER_WEIGHT=Object.freeze({working:1200,episodic:500,project:250,workspace:150,user:100,agent:80});

function tokens(value) {
  return [...new Set((String(value||'').toLowerCase().match(WORDS)||[]).filter(word=>!STOP_WORDS.has(word)))];
}
function clean(value,max=3000) {
  return typeof value==='string'?value.replace(/\\s+/g,' ').trim().slice(0,max):'';
}
function timestamp(value) {
  const parsed=Date.parse(value||'');
  return Number.isFinite(parsed)?parsed:0;
}
function authorityWeight(value) {
  return ({user_curated:80,user_confirmed:80,verified:60,agent_generated:10,unknown:0}[value]??0);
}
function verificationWeight(value) {
  return ({verified:60,user_curated:40,unverified:0,not_applicable:0,disputed:-40}[value]??0);
}

export function normalizeMemoryCandidate(item,index=0) {
  if(!item||typeof item!=='object'||Array.isArray(item)) return null;
  const content=clean(item.content||item.output,4000);
  if(!content) return null;
  const scope=['workspace','project','user','agent','task'].includes(item.scope)?item.scope:'project';
  const tier=['working','episodic','project'].includes(item.memory_tier)?item.memory_tier:
    scope==='task'?'episodic':scope==='project'?'project':'workspace';
  const metadata=item.metadata&&typeof item.metadata==='object'&&!Array.isArray(item.metadata)?item.metadata:{};
  return {
    id:clean(item.id,80)||'memory_'+index,
    title:clean(metadata.title||item.title||item.task_key||'Memory',180),
    content,
    scope,
    tier,
    sourceType:clean(item.source_type||item.sourceType,80)||'unknown',
    authority:clean(metadata.authority||item.authority,40)||'unknown',
    verificationStatus:clean(metadata.verificationStatus||item.verification_status||item.verificationStatus,40)||'unverified',
    factKey:clean(metadata.factKey||item.fact_key,120)||null,
    createdAt:item.created_at||item.createdAt||null,
    sourceRunId:clean(metadata.runId||item.source_run_id,80)||null,
    sourceTaskId:clean(metadata.taskId||item.source_task_id,80)||null,
    originalIndex:index
  };
}

export function rankMemoryCandidates({items=[],query='',now=Date.now(),limit=24}={}) {
  const queryTokens=tokens(query);
  const ranked=(Array.isArray(items)?items:[]).map((item,index)=>normalizeMemoryCandidate(item,index)).filter(Boolean).map(item=>{
    const titleTokens=new Set(tokens(item.title));
    const contentTokens=new Set(tokens(item.content));
    let relevance=0;
    for(const word of queryTokens) {
      if(titleTokens.has(word)) relevance+=5;
      if(contentTokens.has(word)) relevance+=1;
    }
    const ageDays=item.createdAt?Math.max(0,(now-timestamp(item.createdAt))/86400000):365;
    const recency=Math.max(0,Math.round(80-Math.min(80,ageDays)));
    const score=(TIER_WEIGHT[item.tier]||0)+relevance+authorityWeight(item.authority)+verificationWeight(item.verificationStatus)+recency;
    return {...item,score,relevance};
  }).sort((a,b)=>b.score-a.score||a.originalIndex-b.originalIndex);

  const seen=new Map();
  const deduped=[];
  for(const item of ranked) {
    const fingerprint=item.content.toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu,' ').trim();
    const prior=seen.get(fingerprint);
    if(prior) {
      prior.alsoFoundIn=[...prior.alsoFoundIn,item.id].slice(0,8);
      continue;
    }
    item.alsoFoundIn=[];
    seen.set(fingerprint,item);
    deduped.push(item);
  }
  return deduped.slice(0,Math.max(1,Math.min(100,Number(limit)||24)));
}

export function detectMemoryConflicts(items=[]) {
  const groups=new Map();
  for(const item of Array.isArray(items)?items:[]) {
    const key=clean(item?.factKey,120);
    if(!key) continue;
    const fingerprint=clean(item.content,4000).toLowerCase();
    if(!fingerprint) continue;
    if(!groups.has(key)) groups.set(key,new Map());
    const variants=groups.get(key);
    if(!variants.has(fingerprint)) variants.set(fingerprint,[]);
    variants.get(fingerprint).push(item.id);
  }
  return [...groups.entries()].filter(([,variants])=>variants.size>1).map(([factKey,variants])=>({
    factKey,
    unresolved:true,
    variants:[...variants.entries()].slice(0,6).map(([content,sourceIds])=>({content:content.slice(0,500),sourceIds:sourceIds.slice(0,8)}))
  }));
}
