import test from 'node:test';
import assert from 'node:assert/strict';
import { createProcessRateLimiter } from '../src/security/process-rate-limiter.js';
function response(){return {headers:{},statusCode:200,body:null,setHeader(n,v){this.headers[n]=v;},status(c){this.statusCode=c;return this;},json(b){this.body=b;return this;}};}
test('process limiter emits standard headers and continues within limit',async()=>{
 const limiter=createProcessRateLimiter({credentialBroker:{consumeRateLimit:async()=>({allowed:true,limit:4,remaining:3,resetAfterMs:1500})},scope:'http-api',limit:4,windowMs:60000,keyGenerator:req=>req.ip});
 const res=response();let nextCalled=false;await limiter({path:'/api/v1/runs',ip:'127.0.0.1',requestId:'req-1'},res,()=>{nextCalled=true;});
 assert.equal(nextCalled,true);assert.equal(res.headers['RateLimit-Limit'],'4');assert.equal(res.headers['RateLimit-Remaining'],'3');assert.equal(res.headers['RateLimit-Reset'],'2');
});
test('process limiter returns 429 when request limit is exceeded',async()=>{
 const limiter=createProcessRateLimiter({credentialBroker:{consumeRateLimit:async()=>({allowed:false,limit:2,remaining:0,resetAfterMs:2300})},scope:'auth',limit:2,windowMs:60000,keyGenerator:req=>req.ip});
 const res=response();let nextCalled=false;await limiter({path:'/api/v1/auth/login',ip:'127.0.0.1',requestId:'req-2'},res,()=>{nextCalled=true;});
 assert.equal(nextCalled,false);assert.equal(res.statusCode,429);assert.equal(res.headers['Retry-After'],'3');assert.equal(res.body.error.code,'RATE_LIMITED');
});
test('health endpoints bypass request limiting',async()=>{
 const limiter=createProcessRateLimiter({credentialBroker:{consumeRateLimit:async()=>{throw new Error('must not be called');}},scope:'http-api',limit:10,windowMs:60000,keyGenerator:req=>req.ip});
 const res=response();let nextCalled=false;await limiter({path:'/api/v1/health',ip:'127.0.0.1'},res,()=>{nextCalled=true;});assert.equal(nextCalled,true);assert.equal(res.statusCode,200);
});
