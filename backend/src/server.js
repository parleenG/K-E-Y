import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createAuthRouter } from './routes/auth.js';
import { DatabaseConfigurationError } from './db/pool.js';
const app=express(),port=Number(process.env.API_PORT||4000),host=process.env.API_HOST||'127.0.0.1';
const allowedOrigin=process.env.WEB_ORIGIN||'http://localhost:5173',isProduction=process.env.NODE_ENV==='production';
function loopback(a=''){return a==='127.0.0.1'||a==='::1'||a==='::ffff:127.0.0.1';}
app.disable('x-powered-by');app.set('trust proxy',process.env.TRUST_PROXY==='true'?1:false);
app.use((req,res,next)=>{req.requestId=randomUUID();res.setHeader('X-Request-Id',req.requestId);next();});
app.use(helmet());
app.use(cors({origin(origin,cb){if(!origin||origin===allowedOrigin)return cb(null,true);const e=new Error('Origin is not allowed by CORS policy');e.status=403;return cb(e);},credentials:true}));
app.use((req,res,next)=>{if(req.headers['x-byok-key']!==undefined){res.setHeader('Cache-Control','no-store');if(!req.secure&&!(!isProduction&&loopback(req.socket.remoteAddress)))return res.status(426).json({error:{code:'HTTPS_REQUIRED',message:'Provider credentials may only be sent over HTTPS.'},requestId:req.requestId});}next();});
app.use(express.json({limit:'1mb'}));
app.use(rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-7',legacyHeaders:false}));
app.get('/api/health',(_req,res)=>res.json({status:'ok',service:'key-api'}));
app.get('/api/v1/health',(_req,res)=>res.json({status:'ok',service:'key-api',version:'0.1.0',checks:{process:'ok'},dependencies:{database:process.env.DATABASE_URL?'configured':'not_configured'}}));
app.use('/api/v1/auth',createAuthRouter({webOrigin:allowedOrigin,production:isProduction}));
app.use('/api',(_req,res)=>res.status(501).json({error:{code:'NOT_IMPLEMENTED',message:'This API capability has not been implemented yet.'}}));
app.use((error,req,res,_next)=>{
 const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:error instanceof DatabaseConfigurationError?503:error.code==='23505'?409:500;
 const code=error.code==='23505'?'ACCOUNT_ALREADY_EXISTS':error.code||(status===403?'ORIGIN_NOT_ALLOWED':status===413?'PAYLOAD_TOO_LARGE':status===400?'INVALID_REQUEST':status===503?'DATABASE_UNAVAILABLE':'INTERNAL_ERROR');
 const message=status>=500?'The service is temporarily unavailable.':error.code==='23505'?'An account with this email may already exist.':error.message||'The request could not be processed.';
 if(status>=500)console.error('[key-api] request failed',{requestId:req.requestId,status,code});
 res.status(status).json({error:{code,message},requestId:req.requestId});
});
app.listen(port,host,()=>console.log('KEY API listening on http://'+host+':'+port));
