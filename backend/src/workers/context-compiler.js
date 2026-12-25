const DEFAULT_CONTEXT_TOKENS=6000;
const MAX_CONTEXT_TOKENS=12000;
const CHARS_PER_TOKEN=3;
const STOP_WORDS=new Set(['about','after','also','and','are','because','been','before','being','between','both','could','does','each','from','have','into','more','most','must','only','other','over','same','should','some','such','than','that','their','them','then','there','these','they','this','those','through','under','using','very','was','were','what','when','where','which','while','with','would','your','task','work','make','need','ensure','provide']);

function words(value) {
  return String(value||'').toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu)||[];
}
function normalizeOutput(value) {
  return String(value||'').replace(/\s+/g,' ').trim();
}
function safeText(value,max=5000) {
  return typeof value==='string'?value.slice(0,max):'';
}
function sourceReference(item,taskKey,title) {
  return {
    task_key:taskKey,title,
    source_type:safeText(item.source_type,80)||'task_dependency',
    authority:safeText(item.authority,80)||'task_output',
    verification_status:safeText(item.verification_status,80)||'not_applicable',
    memory_tier:safeText(item.memory_tier,40)||null,
    source_run_id:safeText(item.source_run_id,80)||null,
    source_task_id:safeText(item.source_task_id,80)||null
  };
}
function excerpt(value,maxChars) {
  if(value.length<=maxChars) return {text:value,truncated:false};
  if(maxChars<160) return {text:value.slice(0,maxChars),truncated:true};
  const marker='\n[… middle omitted to fit context budget …]\n';
  const available=maxChars-marker.length;
  const head=Math.ceil(available*0.7);
  const tail=available-head;
  return {text:value.slice(0,head)+marker+value.slice(-tail),truncated:true};
}
function relevanceScore(result,queryWords) {
  const titleWords=new Set(words(result.title+' '+result.task_key));
  const outputWords=new Set(words(result.output));
  let score=({working:1200,episodic:500,project:250,workspace:150,user:100,agent:80}[result.memory_tier]||0);
  for(const word of queryWords) {
    if(titleWords.has(word)) score+=4;
    if(outputWords.has(word)) score+=1;
  }
  return score;
}

/**
 * Compiles completed DAG dependencies into a bounded, provenance-preserving context pack.
 * Token counts are conservative estimates; provider-reported usage remains authoritative.
 */
export function compileDependencyContext({
  dependencyResults=[],
  taskTitle='',
  taskInstructions='',
  maxTokens=DEFAULT_CONTEXT_TOKENS
}={}) {
  const budgetTokens=Math.max(256,Math.min(MAX_CONTEXT_TOKENS,Math.floor(Number(maxTokens)||DEFAULT_CONTEXT_TOKENS)));
  const budgetChars=budgetTokens*CHARS_PER_TOKEN;
  const queryWords=[...new Set(words(taskTitle+' '+taskInstructions).filter(word=>!STOP_WORDS.has(word)))].slice(0,128);
  const grouped=new Map();
  let invalidCount=0;

  for(const [index,item] of (Array.isArray(dependencyResults)?dependencyResults:[]).entries()) {
    if(!item||typeof item!=='object'||Array.isArray(item)) { invalidCount++; continue; }
    const taskKey=safeText(item.task_key||item.taskKey,120)||'dependency_'+index;
    const title=safeText(item.title,240)||taskKey;
    const output=safeText(item.output||item.text,200000);
    if(!output.trim()) { invalidCount++; continue; }
    const fingerprint=normalizeOutput(output);
    const existing=grouped.get(fingerprint);
    if(existing) {
      existing.sources.push(sourceReference(item,taskKey,title));
      existing.sourceTruncated=existing.sourceTruncated||item.output_truncated===true||item.outputTruncated===true;
      continue;
    }
    grouped.set(fingerprint,{
      task_key:taskKey,title,output,index,
      source_type:safeText(item.source_type,80),authority:safeText(item.authority,80),
      verification_status:safeText(item.verification_status,80),
      memory_tier:safeText(item.memory_tier,40),
      source_run_id:safeText(item.source_run_id,80),source_task_id:safeText(item.source_task_id,80),
      sourceTruncated:item.output_truncated===true||item.outputTruncated===true,
      sources:[sourceReference(item,taskKey,title)]
    });
  }

  const candidates=[...grouped.values()].map(item=>({...item,score:relevanceScore(item,queryWords)}))
    .sort((a,b)=>b.score-a.score||a.index-b.index);
  const included=[];
  const omitted=[];
  let usedChars=2;
  let truncatedCount=0;

  for(const item of candidates) {
    const base={task_key:item.task_key,title:item.title,source_type:item.source_type||'task_dependency',authority:item.authority||'task_output',verification_status:item.verification_status||'not_applicable',memory_tier:item.memory_tier||null,sources:item.sources};
    const overhead=JSON.stringify({...base,output:'',partial:false}).length+1;
    const available=budgetChars-usedChars-overhead;
    if(available<80) {
      omitted.push({task_key:item.task_key,reason:'context_budget'});
      continue;
    }
    const selected=excerpt(item.output,available);
    const entry={...base,output:selected.text,partial:item.sourceTruncated||selected.truncated};
    const entryChars=JSON.stringify(entry).length+1;
    if(usedChars+entryChars>budgetChars) {
      omitted.push({task_key:item.task_key,reason:'context_budget'});
      continue;
    }
    included.push(entry);
    usedChars+=entryChars;
    if(entry.partial) truncatedCount++;
  }

  return {
    text:JSON.stringify(included),
    budgetTokens,
    estimatedTokens:Math.ceil(usedChars/CHARS_PER_TOKEN),
    includedCount:included.length,
    omittedCount:omitted.length+invalidCount,
    truncatedCount,
    omittedTaskKeys:omitted.map(item=>item.task_key)
  };
}
