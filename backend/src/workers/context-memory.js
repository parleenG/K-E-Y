const MAX_HANDOFF_CHARS=1200;
const SECRET_PATTERN=/(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

export function extractAgentHandoff(value) {
  const raw=typeof value==='string'?value:'';
  const matches=[...raw.matchAll(/<KEY_HANDOFF>([\s\S]*?)<\/KEY_HANDOFF>/gi)];
  if(!matches.length) return {text:raw.trim(),handoff:null};
  const handoff=matches[matches.length-1][1].trim().slice(0,MAX_HANDOFF_CHARS);
  const text=raw.replace(/<KEY_HANDOFF>[\s\S]*?<\/KEY_HANDOFF>/gi,'').trim();
  return {text,handoff:handoff&&handoff.toUpperCase()!=='NONE'&&isSafeProjectHandoff(handoff)?handoff:null};
}

export function isSafeProjectHandoff(value) {
  return typeof value==='string'
    && value.trim().length>0
    && value.length<=MAX_HANDOFF_CHARS
    && !SECRET_PATTERN.test(value);
}
