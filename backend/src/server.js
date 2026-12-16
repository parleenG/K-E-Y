import './config/env.js';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createProcessRateLimiter } from './security/process-rate-limiter.js';
import { createAllowedOrigins, isAllowedOrigin } from './security/origin-policy.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatSessionRouter } from './routes/chat-sessions.js';
import { createAccountRouter } from './routes/account.js';
import { createProviderRouter } from './routes/providers.js';
import { createRunRouter } from './routes/runs.js';
import { createUsageEventsRouter } from './routes/usage-events.js';
import { createBuildRouter } from './routes/builds.js';
import { createWorkspaceRouter } from './routes/workspace.js';
import { createVoiceRouter } from './routes/voice.js';
import { startTaskWorker } from './workers/worker.js';
import { DatabaseConfigurationError, checkDatabase, closeDatabase } from './db/pool.js';
import { getEnvironmentCredentialBroker, closeEnvironmentCredentialBroker } from './security/credential-broker.js';
const app=express(),port=Number(process.env.PORT||process.env.API_PORT||4000),host=process.env.API_HOST||(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1');
const allowedOrigin=process.env.WEB_ORIGIN||'http://localhost:5173',isProduction=process.env.NODE_ENV==='production';
const allowedOrigins=createAllowedOrigins(allowedOrigin,isProduction);
const credentialBroker=getEnvironmentCredentialBroker();
let taskWorkerStatus=process.env.KEY_WORKER_DATABASE_URL?'starting':'not_configured';
let embeddedWorkerPromise=null;
if(process.env.KEY_WORKER_DATABASE_URL) {
  embeddedWorkerPromise=startTaskWorker({credentialBroker}).then((worker)=>{
    worker.start();
    taskWorkerStatus='ok';
    console.log('KEY task worker started in API process.');
    return worker;
  }).catch((error)=>{
    taskWorkerStatus='unavailable';
    console.error('[key-api] task worker unavailable',{code:error.code||'WORKER_START_FAILED'});
    return null;
  });
}
const rateLimitFactory=(options)=>createProcessRateLimiter({credentialBroker,...options});
const globalRateLimiter=rateLimitFactory({scope:'http-api',windowMs:60000,limit:120,keyGenerator:(req)=>req.ip||'unknown'});
app.disable('x-powered-by');app.set('trust proxy',process.env.TRUST_PROXY==='true'?1:false);
app.use((req,res,next)=>{req.requestId=randomUUID();res.setHeader('X-Request-Id',req.requestId);next();});
app.use(helmet());
app.use(cors({origin(origin,cb){if(!origin||isAllowedOrigin(origin,allowedOrigins,isProduction))return cb(null,true);const e=new Error('Origin is not allowed by CORS policy');e.status=403;e.code='ORIGIN_NOT_ALLOWED';return cb(e);},credentials:true}));
app.use((req,res,next)=>{if(req.headers['x-byok-key']!==undefined){res.setHeader('Cache-Control','no-store');return res.status(400).json({error:{code:'CLIENT_CREDENTIALS_REJECTED',message:'Provider credentials must be submitted through the authenticated provider connection flow.'},requestId:req.requestId});}next();});
app.use(express.json({limit:'1mb'}));
app.use(globalRateLimiter);
const healthHandler=async(_req,res)=>{
 let database='ok';
 try { await checkDatabase(); } catch { database='unavailable'; }
 const workerRequired=isProduction;
 const workerReady=taskWorkerStatus==='ok';
 const healthy=database==='ok'&&(!workerRequired||workerReady);
 return res.status(healthy?200:503).json({status:healthy?'ok':'degraded',service:'key-api',version:'0.1.0',checks:{process:'ok',database,credentialStore:'process_memory',taskWorker:taskWorkerStatus},requirements:{taskWorkerRequired:workerRequired},dependencies:{database:process.env.DATABASE_URL?'configured':'not_configured',credentialStore:'process_memory'}});
};
app.get('/api/health',healthHandler);
app.get('/api/v1/health',healthHandler);
app.use('/api/v1/auth',createAuthRouter({webOrigin:allowedOrigin,production:isProduction,rateLimitFactory}));
app.use('/api/v1/chat-sessions',createChatSessionRouter({webOrigin:allowedOrigin,production:isProduction}));
app.use('/api/v1/account',createAccountRouter({production:isProduction,webOrigin:allowedOrigin}));
app.use('/api/v1/providers',createProviderRouter({production:isProduction,webOrigin:allowedOrigin,credentialBroker,rateLimitFactory}));
app.use('/api/v1/runs',createRunRouter({production:isProduction,webOrigin:allowedOrigin}));
app.use('/api/v1/usage-events',createUsageEventsRouter({production:isProduction}));
app.use('/api/v1/builds',createBuildRouter({production:isProduction,webOrigin:allowedOrigin}));
app.use('/api/v1/workspace',createWorkspaceRouter({production:isProduction,webOrigin:allowedOrigin}));
app.use('/api/v1/voice',createVoiceRouter({production:isProduction}));
app.use('/api',(_req,res)=>res.status(501).json({error:{code:'NOT_IMPLEMENTED',message:'This API capability has not been implemented yet.'}}));
app.use((error,req,res,_next)=>{
 const databaseUnavailable=error instanceof DatabaseConfigurationError||['ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','ECONNRESET','EHOSTUNREACH','ENETUNREACH','57P01','57P03','53300'].includes(error.code);
 const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:databaseUnavailable?503:error.code==='23505'?409:500;
 const code=databaseUnavailable?'DATABASE_UNAVAILABLE':error.code==='23505'?'ACCOUNT_ALREADY_EXISTS':error.code||(status===403?'ORIGIN_NOT_ALLOWED':status===413?'PAYLOAD_TOO_LARGE':status===400?'INVALID_REQUEST':status===503?'SERVICE_UNAVAILABLE':'INTERNAL_ERROR');
 const message=status>=500?'The service is temporarily unavailable.':error.code==='23505'?'An account with this email may already exist.':error.message||'The request could not be processed.';
 if(status>=500) {
  const dependencyCode=typeof error.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(error.code)?error.code:undefined;
  const sqlState=typeof error.code==='string'&&/^\d{5}$/.test(error.code)?error.code:undefined;
  console.error('[key-api] request failed',{
   requestId:req.requestId,method:req.method,path:req.path,status,code,
   errorName:typeof error.name==='string'?error.name.slice(0,80):'Error',
   dependencyCode,sqlState
  });
 }
 res.status(status).json({error:{code,message},requestId:req.requestId});
});
const httpServer=app.listen(port,host,()=>console.log('KEY API listening on http://'+host+':'+port));
let shuttingDown=false;
async function shutdown(signal) {
 if(shuttingDown) return;
 shuttingDown=true;
 console.log('KEY API shutting down ('+signal+').');
 const forceCloseTimer=setTimeout(()=>httpServer.closeAllConnections?.(),10000);
 forceCloseTimer.unref();
 await new Promise((resolve)=>httpServer.close(resolve));
 const embeddedWorker=await embeddedWorkerPromise;
 await embeddedWorker?.stop().catch(()=>{});
 await closeEnvironmentCredentialBroker().catch(()=>{});
 await closeDatabase().catch(()=>{});
 clearTimeout(forceCloseTimer);
 process.exit(0);
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
