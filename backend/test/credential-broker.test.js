import test from 'node:test';
import assert from 'node:assert/strict';
import { createCredentialBroker } from '../src/security/credential-broker.js';

const scope={workspaceId:'123e4567-e89b-42d3-a456-426614174000',connectionId:'123e4567-e89b-42d3-a456-426614174001'};

test('provider credentials are process-memory only and expire after the configured TTL',async()=>{
 let now=1_000_000;const broker=createCredentialBroker({ttl:86400,now:()=>now});
 const created=await broker.put(scope,'provider-secret');
 assert.equal(created.ttlSeconds,86400);assert.equal((await broker.get(scope)).secret,'provider-secret');
 now+=86400*1000+1;assert.equal(await broker.get(scope),null);
});
test('credential access renews the sliding 24-hour expiry',async()=>{
 let now=10_000;const broker=createCredentialBroker({ttl:86400,now:()=>now});
 await broker.put(scope,'provider-secret');now+=12*60*60*1000;
 const renewed=await broker.get(scope);assert.equal(renewed.secret,'provider-secret');assert.equal(renewed.ttlSeconds,86400);
 assert.equal((await broker.inspect(scope)).ttlSeconds,86400);
});
test('inspection does not renew, disconnect deletes immediately, and clear wipes all sessions',async()=>{
 let now=1000;const broker=createCredentialBroker({ttl:86400,now:()=>now});
 await broker.put(scope,'provider-secret');now+=1000;
 assert.equal((await broker.inspect(scope)).ttlSeconds,86399);assert.equal(await broker.remove(scope),1);
 assert.equal(await broker.inspect(scope),null);await broker.put(scope,'another-secret');broker.clear();assert.equal(await broker.get(scope),null);
});
test('credential broker rejects invalid scope and invalid credential values',async()=>{
 const broker=createCredentialBroker();
 await assert.rejects(()=>broker.put({workspaceId:'not-a-workspace',connectionId:scope.connectionId},'secret'),{code:'INVALID_CREDENTIAL_SCOPE'});
 await assert.rejects(()=>broker.put(scope,''),{code:'INVALID_CREDENTIAL'});
});
test('credential store enforces a bounded session capacity',async()=>{
 const broker=createCredentialBroker({maxCredentialSessions:1});
 await broker.put(scope,'first-secret');
 await assert.rejects(()=>broker.put({workspaceId:scope.workspaceId,connectionId:'123e4567-e89b-42d3-a456-426614174002'},'second-secret'),{code:'CREDENTIAL_SESSION_CAPACITY_REACHED'});
});
test('process-local rate limits use isolated fixed windows and reset after expiry',async()=>{
 let now=5000;const broker=createCredentialBroker({now:()=>now});
 const request={scope:'provider-chat',identifier:'user-a',limit:2,windowMs:60000};
 assert.deepEqual(await broker.consumeRateLimit(request),{allowed:true,limit:2,remaining:1,resetAfterMs:60000});
 assert.deepEqual(await broker.consumeRateLimit(request),{allowed:true,limit:2,remaining:0,resetAfterMs:60000});
 assert.deepEqual(await broker.consumeRateLimit(request),{allowed:false,limit:2,remaining:0,resetAfterMs:60000});
 assert.equal((await broker.consumeRateLimit({...request,identifier:'user-b'})).allowed,true);
 assert.equal((await broker.consumeRateLimit({...request,scope:'provider-validation'})).allowed,true);
 now+=60001;assert.equal((await broker.consumeRateLimit(request)).allowed,true);
});
test('rate-limit counters reject invalid parameters',async()=>{
 const broker=createCredentialBroker();
 await assert.rejects(()=>broker.consumeRateLimit({scope:'bad scope',identifier:'ip',limit:1,windowMs:1000}),TypeError);
 await assert.rejects(()=>broker.consumeRateLimit({scope:'auth',identifier:'ip',limit:0,windowMs:1000}),TypeError);
});
