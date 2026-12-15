import { createHash } from 'node:crypto';

const DEFAULT_TTL_SECONDS=24*60*60;
const MIN_TTL_SECONDS=60;
const MAX_TTL_SECONDS=7*24*60*60;
const MAX_RATE_LIMIT_ENTRIES=50000;
const MAX_CREDENTIAL_SESSIONS=10000;

export class CredentialBrokerConfigurationError extends Error {
  constructor(message='The in-memory credential store is unavailable.') {
    super(message);
    this.name='CredentialBrokerConfigurationError';
    this.code='CREDENTIAL_BROKER_UNAVAILABLE';
    this.status=503;
  }
}

function validateScope({workspaceId,connectionId}) {
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(typeof workspaceId!=='string'||!uuid.test(workspaceId)||typeof connectionId!=='string'||!uuid.test(connectionId)) {
    const error=new Error('A valid workspace and provider connection are required.');
    error.code='INVALID_CREDENTIAL_SCOPE';error.status=400;throw error;
  }
}
function scopeKey(scope) { validateScope(scope);return scope.workspaceId+':'+scope.connectionId; }
function ttlSeconds(value=process.env.KEY_CREDENTIAL_SESSION_TTL_SECONDS) {
  const parsed=Number(value||DEFAULT_TTL_SECONDS);
  if(!Number.isInteger(parsed)||parsed<MIN_TTL_SECONDS||parsed>MAX_TTL_SECONDS) {
    throw new CredentialBrokerConfigurationError('KEY_CREDENTIAL_SESSION_TTL_SECONDS must be between 60 seconds and 7 days.');
  }
  return parsed;
}

export function createCredentialBroker({ttl=DEFAULT_TTL_SECONDS,now=()=>Date.now(),maxRateLimitEntries=MAX_RATE_LIMIT_ENTRIES,maxCredentialSessions=MAX_CREDENTIAL_SESSIONS}={}) {
  const sessionTtl=ttlSeconds(ttl);
  const sessions=new Map();
  const rateLimits=new Map();

  function pruneExpired() {
    const time=now();
    for(const [key,item] of sessions) if(item.expiresAt<=time) sessions.delete(key);
    for(const [key,item] of rateLimits) if(item.expiresAt<=time) rateLimits.delete(key);
  }

  async function put(scope,secret) {
    if(typeof secret!=='string'||!secret.trim()||Buffer.byteLength(secret,'utf8')>8192) {
      const error=new Error('Provider credential is invalid.');error.code='INVALID_CREDENTIAL';error.status=400;throw error;
    }
    pruneExpired();
    const key=scopeKey(scope);
    if(!sessions.has(key)&&sessions.size>=maxCredentialSessions) {
      const error=new CredentialBrokerConfigurationError('The in-memory provider session capacity has been reached.');
      error.code='CREDENTIAL_SESSION_CAPACITY_REACHED';throw error;
    }
    const expiresAt=now()+sessionTtl*1000;
    sessions.set(key,{secret:secret.trim(),expiresAt});
    return {expiresAt:new Date(expiresAt).toISOString(),ttlSeconds:sessionTtl};
  }
  async function get(scope) {
    pruneExpired();
    const item=sessions.get(scopeKey(scope));
    if(!item)return null;
    item.expiresAt=now()+sessionTtl*1000;
    return {secret:item.secret,expiresAt:new Date(item.expiresAt).toISOString(),ttlSeconds:sessionTtl};
  }
  async function inspect(scope) {
    pruneExpired();
    const item=sessions.get(scopeKey(scope));
    if(!item)return null;
    return {expiresAt:new Date(item.expiresAt).toISOString(),ttlSeconds:Math.max(0,Math.ceil((item.expiresAt-now())/1000))};
  }
  async function renew(scope) {
    const active=await get(scope);
    return active?{expiresAt:active.expiresAt,ttlSeconds:active.ttlSeconds}:null;
  }
  async function remove(scope) {
    pruneExpired();
    return sessions.delete(scopeKey(scope))?1:0;
  }
  async function consumeRateLimit({scope,identifier,limit,windowMs}) {
    if(typeof scope!=='string'||!/^[a-z0-9:_-]{1,80}$/i.test(scope)
      ||typeof identifier!=='string'||!identifier||identifier.length>512
      ||!Number.isInteger(limit)||limit<1||limit>100000
      ||!Number.isInteger(windowMs)||windowMs<1000||windowMs>86400000) {
      throw new TypeError('Invalid process rate-limit parameters.');
    }
    pruneExpired();
    const digest=createHash('sha256').update(identifier,'utf8').digest('hex');
    const key=scope+':'+digest;
    const time=now();
    let item=rateLimits.get(key);
    if(!item||item.expiresAt<=time)item={count:0,expiresAt:time+windowMs};
    item.count+=1;
    rateLimits.set(key,item);
    if(rateLimits.size>maxRateLimitEntries) {
      for(const [entry,value] of rateLimits) if(value.expiresAt<=time) rateLimits.delete(entry);
      while(rateLimits.size>maxRateLimitEntries) rateLimits.delete(rateLimits.keys().next().value);
    }
    const resetAfterMs=Math.max(0,item.expiresAt-time);
    return {allowed:item.count<=limit,limit,remaining:Math.max(0,limit-item.count),resetAfterMs};
  }
  const health=async()=>({status:'ok',storage:'process-memory'});
  function clear() { sessions.clear();rateLimits.clear(); }

  return Object.freeze({put,get,inspect,renew,remove,consumeRateLimit,health,clear,ttlSeconds:sessionTtl});
}

let environmentBroker;
export function getEnvironmentCredentialBroker() {
  if(!environmentBroker)environmentBroker=createCredentialBroker();
  return environmentBroker;
}
export async function closeEnvironmentCredentialBroker() {
  environmentBroker?.clear();
  environmentBroker=undefined;
}
