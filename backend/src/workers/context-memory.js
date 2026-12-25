const MAX_HANDOFF_CHARS=1200;
const SECRET_PATTERN=/(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|Bearer\\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const HANDOFF_LIST_FIELDS=['findings','decisions','evidence','constraints','artifacts','openQuestions'];

function normalizeList(value) {
  if(!Array.isArray(value)) return [];
  return value.filter(item=>typeof item==='string'&&item.trim())
    .slice(0,2).map(item=>item.trim().slice(0,60));
}

export function normalizeAgentHandoff(value) {
  if(typeof value!=='string'||!value.trim()) return null;
  const raw=value.trim();
  let parsed;
  try { parsed=JSON.parse(raw); } catch { return raw.slice(0,MAX_HANDOFF_CHARS); }
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.version!==1) return raw.slice(0,MAX_HANDOFF_CHARS);
  const normalized={
    version:1,
    summary:typeof parsed.summary==='string'?parsed.summary.trim().slice(0,180):'',
    findings:normalizeList(parsed.findings),
    decisions:normalizeList(parsed.decisions),
    evidence:normalizeList(parsed.evidence),
    constraints:normalizeList(parsed.constraints),
    artifacts:normalizeList(parsed.artifacts),
    openQuestions:normalizeList(parsed.openQuestions)
  };
  if(!normalized.summary&&!HANDOFF_LIST_FIELDS.some(field=>normalized[field].length)) return null;
  const serialized=JSON.stringify(normalized);
  return serialized.length<=MAX_HANDOFF_CHARS?serialized:null;
}

export function extractAgentHandoff(value) {
  const raw=typeof value==='string'?value:'';
  const matches=[...raw.matchAll(/<KEY_HANDOFF>([\\s\\S]*?)<\\/KEY_HANDOFF>/gi)];
  if(!matches.length) return {text:raw.trim(),handoff:null};
  const body=matches[matches.length-1][1].trim();
  const text=raw.replace(/<KEY_HANDOFF>[\\s\\S]*?<\\/KEY_HANDOFF>/gi,'').trim();
  const handoff=body&&body.toUpperCase()!=='NONE'?normalizeAgentHandoff(body):null;
  return {text,handoff:handoff&&isSafeProjectHandoff(handoff)?handoff:null};
}

export function isSafeProjectHandoff(value) {
  return typeof value==='string'
    && value.trim().length>0
    && value.length<=MAX_HANDOFF_CHARS
    && !SECRET_PATTERN.test(value);
}
