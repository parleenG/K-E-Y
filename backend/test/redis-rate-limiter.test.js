import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedisRateLimiter } from '../src/security/redis-rate-limiter.js';

function response() {
  return {
    headers:{},
    statusCode:200,
    body:null,
    setHeader(name,value){this.headers[name]=value;},
    status(code){this.statusCode=code;return this;},
    json(body){this.body=body;return this;}
  };
}

test('shared Redis limiter emits standard headers and continues within the limit',async()=>{
  const limiter=createRedisRateLimiter({
    credentialBroker:{consumeRateLimit:async()=>({allowed:true,limit:4,remaining:3,resetAfterMs:1500})},
    scope:'http-api',limit:4,windowMs:60000,keyGenerator:req=>req.ip
  });
  const res=response();let nextCalled=false;
  await limiter({path:'/api/v1/runs',ip:'127.0.0.1',requestId:'req-1'},res,()=>{nextCalled=true;});
  assert.equal(nextCalled,true);
  assert.equal(res.headers['RateLimit-Limit'],'4');
  assert.equal(res.headers['RateLimit-Remaining'],'3');
  assert.equal(res.headers['RateLimit-Reset'],'2');
});

test('shared Redis limiter rejects excess requests with Retry-After',async()=>{
  const limiter=createRedisRateLimiter({
    credentialBroker:{consumeRateLimit:async()=>({allowed:false,limit:2,remaining:0,resetAfterMs:2300})},
    scope:'auth',limit:2,windowMs:60000,keyGenerator:req=>req.ip
  });
  const res=response();let nextCalled=false;
  await limiter({path:'/api/v1/auth/login',ip:'127.0.0.1',requestId:'req-2'},res,()=>{nextCalled=true;});
  assert.equal(nextCalled,false);
  assert.equal(res.statusCode,429);
  assert.equal(res.headers['Retry-After'],'3');
  assert.equal(res.body.error.code,'RATE_LIMITED');
});

test('shared Redis limiter fails closed when the shared store is unavailable',async()=>{
  const limiter=createRedisRateLimiter({
    credentialBroker:{consumeRateLimit:async()=>{throw new Error('offline');}},
    scope:'http-api',limit:10,windowMs:60000,keyGenerator:req=>req.ip
  });
  const res=response();let nextCalled=false;
  await limiter({path:'/api/v1/runs',ip:'127.0.0.1',requestId:'req-3'},res,()=>{nextCalled=true;});
  assert.equal(nextCalled,false);
  assert.equal(res.statusCode,503);
  assert.equal(res.body.error.code,'RATE_LIMITER_UNAVAILABLE');
});

test('health endpoints bypass shared request limiting so outages remain observable',async()=>{
  const limiter=createRedisRateLimiter({
    credentialBroker:{consumeRateLimit:async()=>{throw new Error('must not be called');}},
    scope:'http-api',limit:10,windowMs:60000,keyGenerator:req=>req.ip
  });
  const res=response();let nextCalled=false;
  await limiter({path:'/api/v1/health',ip:'127.0.0.1'},res,()=>{nextCalled=true;});
  assert.equal(nextCalled,true);
  assert.equal(res.statusCode,200);
});
