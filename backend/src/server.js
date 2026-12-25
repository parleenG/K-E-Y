import './config/env.js';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createAuthRouter } from './routes/auth.js';
import { createChatSessionRouter } from './routes/chat-sessions.js';
import { createAccountRouter } from './routes/account.js';
import { createProviderRouter } from './routes/providers.js';
import { createRunRouter } from './routes/runs.js';
import { createUsageEventsRouter } from './routes/usage-events.js';
import { createMaxIndexRouter } from './routes/max-index.js';
import { createMaxSubscriptionRouter } from './routes/max-subscription.js';
import { createMaxMonitoringRouter } from './routes/max-monitoring.js';
import { createMaxChatRouter } from './routes/max-chat.js';
import { createMaxInferenceAdapter } from './max/inference.js';
import { createBuildRouter } from './routes/builds.js';
import { createWorkspaceRouter } from './routes/workspace.js';
import { createVoiceRouter } from './routes/voice.js';
import { createExtensionsRouter } from './routes/extensions.js';
import { DatabaseConfigurationError, withUserTransaction } from './db/pool.js';
const app=express(),port=Number(process.env.API_PORT||4000),host=process.env.API_HOST||'127.0.0.1';
const allowedOrigin=process.env.WEB_ORIGIN||'http://localhost:5173';
const allowedOrigins=[...new Set([...(process.env.WEB_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean),allowedOrigin])];
const isProduction=process.env.NODE_ENV==='production';
const maxInferenceAdapter=createMaxInferenceAdapter();
const rateLimitFactory=undefined;
const globalRateLimiter=rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-7',legacyHeaders:false});
app.disable('x-powered-by');app.set('trust proxy',process.env.TRUST_PROXY==='true'?1:false);
app.use((req,res,next)=>{req.requestId=randomUUID();res.setHeader('X-Request-Id',req.requestId);next();});
app.use(helmet());
app.use(cors({origin(origin,cb){if(!origin||allowedOrigins.includes(origin))return cb(null,true);const e=new Error('Origin is not allowed by CORS policy');e.status=403;return cb(e);},credentials:true}));
app.use((req,res,next)=>{if(req.headers['x-byok-key']!==undefined){res.setHeader('Cache-Control','no-store');return res.status(400).json({error:{code:'CLIENT_CREDENTIALS_REJECTED',message:'Provider credentials must be submitted through the authenticated provider connection flow.'},requestId:req.requestId});}next();});
app.use(express.json({limit:'1mb'}));
app.use(globalRateLimiter);
app.get('/api/health',(_req,res)=>res.json({status:'ok',service:'key-api'}));
app.get('/api/v1/health',async(_req,res)=>{
 try {
  await withUserTransaction(randomUUID(),async(db)=>db.query('SELECT 1'));
  const byokReady=Buffer.from(process.env.KEY_BYOK_ENCRYPTION_KEY||'','base64url').length===32;
  return res.json({status:'ok',service:'key-api',version:'0.1.0',checks:{process:'ok',database:'ready',providerCredentials:byokReady?'ready':'not_configured'}});
 } catch {
  return res.status(503).json({status:'degraded',service:'key-api',version:'0.1.0',checks:{process:'ok',database:'unavailable'}});
 }
});
app.use('/api/v1/auth',createAuthRouter({webOrigin:allowedOrigins,production:isProduction,rateLimitFactory}));
app.use('/api/v1/chat-sessions',createChatSessionRouter({webOrigin:allowedOrigins,production:isProduction}));
app.use('/api/v1/account',createAccountRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/providers',createProviderRouter({production:isProduction,webOrigin:allowedOrigins,rateLimitFactory}));
app.use('/api/v1/runs',createRunRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/usage-events',createUsageEventsRouter({production:isProduction}));
app.use('/api/v1/max/subscription',createMaxSubscriptionRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/max/monitoring',createMaxMonitoringRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/max/chat',createMaxChatRouter({production:isProduction,webOrigin:allowedOrigins,inferenceAdapter:maxInferenceAdapter,rateLimitFactory}));
app.use('/api/v1/max/index',createMaxIndexRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/builds',createBuildRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/workspace',createWorkspaceRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api/v1/voice',createVoiceRouter({production:isProduction}));
app.use('/api/v1/extensions',createExtensionsRouter({production:isProduction,webOrigin:allowedOrigins}));
app.use('/api',(_req,res)=>res.status(501).json({error:{code:'NOT_IMPLEMENTED',message:'This API capability has not been implemented yet.'}}));
app.use((error,req,res,_next)=>{
 const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:error instanceof DatabaseConfigurationError?503:error.code==='23505'?409:500;
 const code=error.code==='23505'?'ACCOUNT_ALREADY_EXISTS':error.code||(status===403?'ORIGIN_NOT_ALLOWED':status===413?'PAYLOAD_TOO_LARGE':status===400?'INVALID_REQUEST':status===503?'DATABASE_UNAVAILABLE':'INTERNAL_ERROR');
 const message=status>=500?'The service is temporarily unavailable.':error.code==='23505'?'An account with this email may already exist.':error.message||'The request could not be processed.';
 if(status>=500)console.error('[key-api] request failed',{requestId:req.requestId,status,code});
 res.status(status).json({error:{code,message},requestId:req.requestId});
});
const httpServer=app.listen(port,host,()=>console.log('KEY API listening on http://'+host+':'+port));
let shuttingDown=false;
async function shutdown(signal) {
 if(shuttingDown) return;
 shuttingDown=true;
 console.log('KEY API shutting down ('+signal+').');
 httpServer.close(()=>{});
 process.exit(0);
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
