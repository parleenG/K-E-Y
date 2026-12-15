import { randomBytes, randomUUID, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { withUserTransaction } from '../db/pool.js';
import { createAllowedOrigins, isAllowedOrigin } from '../security/origin-policy.js';

const scrypt=promisify(scryptCallback);
const SESSION_DAYS=30;
const TERMS_DOCUMENT_VERSION='2026.1.0';
const SESSION_MS=SESSION_DAYS*24*60*60*1000;
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DUMMY_SALT=Buffer.from('key-auth-dummy-salt');
const DUMMY_HASH=Buffer.alloc(64,7);

export class AuthInputError extends Error {
  constructor(message,status=400,code='INVALID_INPUT') { super(message); this.status=status; this.code=code; }
}

export async function hashPassword(password) {
  if(typeof password!=='string') throw new AuthInputError('Password is required.');
  const bytes=Buffer.byteLength(password,'utf8');
  if(bytes<12||bytes>256) throw new AuthInputError('Password must be between 12 and 256 UTF-8 bytes.');
  const salt=randomBytes(16);
  const derived=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
  return 'scrypt$16384$8$1$'+salt.toString('base64url')+'$'+Buffer.from(derived).toString('base64url');
}

export async function verifyPassword(password,encoded) {
  if(typeof password!=='string'||typeof encoded!=='string') return false;
  const parts=encoded.split('$');
  const valid=parts.length===6&&parts[0]==='scrypt'&&parts[1]==='16384'&&parts[2]==='8'&&parts[3]==='1';
  const salt=valid?Buffer.from(parts[4],'base64url'):DUMMY_SALT;
  const expected=valid?Buffer.from(parts[5],'base64url'):DUMMY_HASH;
  if(salt.length<8||salt.length>64||expected.length!==64) return false;
  const derived=Buffer.from(await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024}));
  return valid&&timingSafeEqual(derived,expected);
}

function digest(token) { return createHash('sha256').update(token,'utf8').digest(); }
function cookieName(production) { return production?'__Host-key_session':'key_session'; }
function readCookie(header,name) {
  if(typeof header!=='string') return null;
  for(const part of header.split(';')) {
    const index=part.indexOf('=');
    if(index>=0&&part.slice(0,index).trim()===name) {
      try { return decodeURIComponent(part.slice(index+1).trim()); } catch { return null; }
    }
  }
  return null;
}
function serializeCookie(name,value,production,maxAge) {
  return [name+'='+encodeURIComponent(value),'Path=/','HttpOnly','SameSite=Lax',
    'Max-Age='+Math.max(0,Math.floor(maxAge/1000)),production?'Secure':''].filter(Boolean).join('; ');
}
function publicUser(row) {
  return {
    id:row.id,email:row.email,name:row.display_name,displayName:row.display_name,
    emailVerified:Boolean(row.email_verified_at),ageAttested18Plus:Boolean(row.age_attested_at),
    createdAt:row.created_at
  };
}
function validAdultDateOfBirth(value,now=new Date()) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year,month,day]=value.split('-').map(Number);
  const date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day) return false;
  let age=now.getUTCFullYear()-year;
  if(now.getUTCMonth()<month-1||(now.getUTCMonth()===month-1&&now.getUTCDate()<day)) age--;
  return age>=18;
}
function asyncRoute(handler) { return (req,res,next)=>Promise.resolve(handler(req,res,next)).catch(next); }

export function createAuthMiddleware({production=false,databaseContext={withUserTransaction}}={}) {
  const name=cookieName(production);
  return async function authenticate(req,_res,next) {
    try {
      const value=readCookie(req.headers.cookie,name);
      if(!value) return next();
      const separator=value.indexOf('.');
      if(separator<0) return next();
      const userId=value.slice(0,separator);
      const secret=value.slice(separator+1);
      if(!UUID_PATTERN.test(userId)||!/^[A-Za-z0-9_-]{40,}$/.test(secret)) return next();

      const account=await databaseContext.withUserTransaction(userId,async(db)=>{
        const result=await db.query(
          "SELECT u.id,u.email,u.display_name,u.email_verified_at,u.age_attested_at,u.created_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.user_id=$1 AND s.token_hash=$2 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active' LIMIT 1",
          [userId,digest(secret)]
        );
        if(result.rowCount!==1) return null;
        await db.query('UPDATE sessions SET last_seen_at=now() WHERE user_id=$1 AND token_hash=$2',[userId,digest(secret)]);
        const workspaces=await db.query(
          "SELECT w.id,w.name,m.role FROM workspace_memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.status='active' ORDER BY m.created_at ASC",
          [userId]
        );
        return {user:result.rows[0],workspaces:workspaces.rows};
      });
      if(account) req.auth={user:publicUser(account.user),userId,workspaces:account.workspaces};
      return next();
    } catch(error) { return next(error); }
  };
}

export function createAuthRouter({
  webOrigin='http://localhost:5173',
  production=false,
  databaseContext={withUserTransaction},
  rateLimitFactory
}={}) {
  const router=Router();
  const name=cookieName(production);
  const allowedOrigins=createAllowedOrigins(webOrigin,production);
  const limiter=rateLimitFactory
    ? rateLimitFactory({scope:'auth',windowMs:15*60*1000,limit:10,keyGenerator:(req)=>req.ip||'unknown'})
    : rateLimit({
      windowMs:15*60*1000,limit:10,standardHeaders:'draft-7',legacyHeaders:false,
      message:{error:{code:'AUTH_RATE_LIMITED',message:'Too many authentication attempts. Try again later.'}}
    });

  function assertSameOrigin(req) {
    const origin=req.get('origin');
    if(!isAllowedOrigin(origin,allowedOrigins,production)) {
      throw new AuthInputError('Request origin is not allowed.',403,'ORIGIN_NOT_ALLOWED');
    }
  }

  const authenticate=createAuthMiddleware({production,databaseContext});

  router.post('/register',limiter,asyncRoute(async(req,res)=>{
    assertSameOrigin(req);
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const displayName=typeof req.body?.displayName==='string'?req.body.displayName.trim().slice(0,80):'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) throw new AuthInputError('Enter a valid email address.');
    if(!displayName) throw new AuthInputError('Display name is required.');
    // The shipped product currently declares an 18+ gate. The server enforces
    // it independently of the browser and stores evidence, not the DOB itself.
    if(!validAdultDateOfBirth(req.body?.dateOfBirth)) {
      throw new AuthInputError('Registration is unavailable because the 18+ age requirement was not met.',403,'AGE_GATE');
    }
    if(req.body?.termsAccepted!==true||req.body?.termsVersion!==TERMS_DOCUMENT_VERSION) {
      throw new AuthInputError('Accept the current Terms & Privacy Policy before creating an account.',400,'TERMS_REQUIRED');
    }
    const passwordHash=await hashPassword(req.body?.password);
    const userId=randomUUID(),workspaceId=randomUUID();
    const secret=randomBytes(32).toString('base64url');
    const expiresAt=new Date(Date.now()+SESSION_MS);

    const result=await databaseContext.withUserTransaction(userId,async(db)=>{
      const inserted=await db.query(
        "INSERT INTO users (id,email,display_name,password_hash,age_attested_at,age_policy_version) VALUES ($1,$2,$3,$4,now(),'18-plus-v1') RETURNING id,email,display_name,email_verified_at,age_attested_at,created_at",
        [userId,email,displayName,passwordHash]
      );
      await db.query(
        'INSERT INTO account_consents (id,user_id,document_type,document_version,granted,lawful_basis) VALUES ($1,$2,$3,$4,true,$5)',
        [randomUUID(),userId,'terms_and_privacy_bundle',TERMS_DOCUMENT_VERSION,'contract']
      );
      const workspaceName=displayName+"'s workspace";
      await db.query('INSERT INTO workspaces (id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4)',
        [workspaceId,workspaceName,'personal-'+userId,userId]);
      await db.query('INSERT INTO workspace_memberships (workspace_id,user_id,role,status) VALUES ($1,$2,$3,$4)',
        [workspaceId,userId,'owner','active']);
      await db.query('INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
        [userId,digest(secret),expiresAt]);
      return {user:inserted.rows[0],workspaces:[{id:workspaceId,name:workspaceName,role:'owner'}]};
    },workspaceId);

    res.setHeader('Set-Cookie',serializeCookie(name,userId+'.'+secret,production,SESSION_MS));
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({
      user:publicUser(result.user),workspaces:result.workspaces,
      session:{expiresIn:SESSION_DAYS*86400}
    });
  }));

  router.post('/login',limiter,asyncRoute(async(req,res)=>{
    assertSameOrigin(req);
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const password=typeof req.body?.password==='string'?req.body.password:'';
    if(!email||email.length>254||Buffer.byteLength(password,'utf8')>256) {
      throw new AuthInputError('Email or password is incorrect.',401,'INVALID_CREDENTIALS');
    }

    const lookup=await databaseContext.withUserTransaction(randomUUID(),async(db)=>{
      const result=await db.query('SELECT * FROM key_auth_lookup_user($1)',[email]);
      return result.rows[0]||null;
    });
    const matches=await verifyPassword(password,lookup?.password_hash||'invalid');
    if(!lookup||lookup.status!=='active'||!matches) {
      throw new AuthInputError('Email or password is incorrect.',401,'INVALID_CREDENTIALS');
    }

    const secret=randomBytes(32).toString('base64url');
    const expiresAt=new Date(Date.now()+SESSION_MS);
    const account=await databaseContext.withUserTransaction(lookup.id,async(db)=>{
      const current=await db.query(
        "SELECT id,email,display_name,email_verified_at,age_attested_at,created_at FROM users WHERE id=$1 AND status='active'",
        [lookup.id]
      );
      if(current.rowCount!==1||!current.rows[0].age_attested_at) {
        throw new AuthInputError('Account age verification is required.',403,'AGE_GATE');
      }
      await db.query('INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
        [lookup.id,digest(secret),expiresAt]);
      const workspaces=await db.query(
        "SELECT w.id,w.name,m.role FROM workspace_memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.status='active' ORDER BY m.created_at ASC",
        [lookup.id]
      );
      return {user:current.rows[0],workspaces:workspaces.rows};
    });

    res.setHeader('Set-Cookie',serializeCookie(name,lookup.id+'.'+secret,production,SESSION_MS));
    res.setHeader('Cache-Control','no-store');
    return res.json({
      user:publicUser(account.user),workspaces:account.workspaces,
      session:{expiresIn:SESSION_DAYS*86400}
    });
  }));

  router.get('/me',authenticate,(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    return res.json({user:req.auth.user,workspaces:req.auth.workspaces});
  });

  router.post('/logout',authenticate,asyncRoute(async(req,res)=>{
    assertSameOrigin(req);
    const value=readCookie(req.headers.cookie,name);
    if(req.auth&&value) {
      const secret=value.slice(value.indexOf('.')+1);
      await databaseContext.withUserTransaction(req.auth.userId,async(db)=>{
        await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND token_hash=$2 AND revoked_at IS NULL',
          [req.auth.userId,digest(secret)]);
      });
    }
    res.setHeader('Set-Cookie',serializeCookie(name,'',production,0));
    res.setHeader('Cache-Control','no-store');
    return res.status(204).end();
  }));

  return router;
}
