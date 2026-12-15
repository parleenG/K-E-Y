import { isIP } from 'node:net';

const DEFAULT_DEV_ORIGIN='http://localhost:5173';
const DEV_PORTS=new Set(['5173','5174']);
function isPrivateIpv4(host) {
 const parts=host.split('.').map(Number);
 if(parts.length!==4||parts.some(value=>!Number.isInteger(value)||value<0||value>255))return false;
 const [a,b]=parts;
 return a===10||a===127||(a===172&&b>=16&&b<=31)||(a===192&&b===168)
   ||(a===169&&b===254)||(a===100&&b>=64&&b<=127);
}
function isPrivateDevelopmentHost(hostname) {
 const host=hostname.replace(/^\[|\]$/g,'').toLowerCase();
 if(host==='localhost'||host.endsWith('.localhost')||host==='::1')return true;
 const version=isIP(host);
 if(version===4)return isPrivateIpv4(host);
 if(version===6)return host.startsWith('fc')||host.startsWith('fd')||host.startsWith('fe8')||host.startsWith('fe9')||host.startsWith('fea')||host.startsWith('feb');
 return false;
}

export function createAllowedOrigins(webOrigin=DEFAULT_DEV_ORIGIN,production=false) {
 const origins=new Set();
 const configured=typeof webOrigin==='string'?webOrigin.split(','):[];
 for(const candidate of configured) {
  const value=candidate.trim();if(!value)continue;
  try {
   const parsed=new URL(value);
   if((parsed.protocol==='https:'||parsed.protocol==='http:')&&parsed.origin===value)origins.add(parsed.origin);
  } catch {}
 }
 if(!production) {
  for(const host of ['localhost','127.0.0.1','[::1]']) {
   origins.add('http://'+host+':5173');
   origins.add('http://'+host+':5174');
  }
  if(origins.size===0)origins.add(DEFAULT_DEV_ORIGIN);
 }
 return origins;
}

export function isAllowedOrigin(origin,allowedOrigins,production=false) {
 if(typeof origin!=='string'||!origin.trim())return !production;
 if(origin==='null'||!(allowedOrigins instanceof Set))return false;
 try {
  const parsed=new URL(origin);
  if(!['http:','https:'].includes(parsed.protocol)||parsed.origin!==origin)return false;
  if(allowedOrigins.has(parsed.origin))return true;
  return !production&&parsed.protocol==='http:'&&DEV_PORTS.has(parsed.port)&&isPrivateDevelopmentHost(parsed.hostname);
 } catch { return false; }
}
