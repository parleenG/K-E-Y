import test from 'node:test';
import assert from 'node:assert/strict';
import { createCredentialBroker, assertVolatileCredentialStore } from '../src/security/credential-broker.js';

function fakeRedis({now=()=>Date.now(),save='',appendonly='no',evictionPolicy='noeviction',slowlogThreshold='-1'}={}) {
  const values=new Map();
  return {
    values,
    isOpen:true,
    async ping(){return 'PONG';},
    async set(key,value,{EX}){values.set(key,{value,expiresAt:now()+EX*1000});return 'OK';},
    async get(key){const item=values.get(key);if(!item)return null;if(item.expiresAt<=now()){values.delete(key);return null;}return item.value;},
    async expire(key,seconds){const item=values.get(key);if(!item||item.expiresAt<=now()){values.delete(key);return 0;}item.expiresAt=now()+seconds*1000;return 1;},
    async ttl(key){const item=values.get(key);if(!item||item.expiresAt<=now()){values.delete(key);return -2;}return Math.ceil((item.expiresAt-now())/1000);},
    async del(key){return values.delete(key)?1:0;},
    async configGet(name){if(name==='save')return {save};if(name==='appendonly')return {appendonly};if(name==='maxmemory-policy')return {'maxmemory-policy':evictionPolicy};return {'slowlog-log-slower-than':slowlogThreshold};}
  };
}
const scope={workspaceId:'123e4567-e89b-42d3-a456-426614174000',connectionId:'123e4567-e89b-42d3-a456-426614174001'};

test('credential sessions are stored only in volatile broker memory and expire after the configured TTL',async()=>{
  let now=1_000_000;
  const client=fakeRedis({now:()=>now});
  const broker=createCredentialBroker({client,ttl:86400,now:()=>now});
  const created=await broker.put(scope,'provider-secret');
  assert.equal(created.ttlSeconds,86400);
  assert.equal(await client.get('key:credential-session:v1:'+scope.workspaceId+':'+scope.connectionId),'provider-secret');
  assert.equal((await broker.get(scope)).secret,'provider-secret');
  now+=86400*1000+1;
  assert.equal(await broker.get(scope),null);
});

test('credential access renews the sliding 24-hour expiry',async()=>{
  let now=10_000;
  const client=fakeRedis({now:()=>now});
  const broker=createCredentialBroker({client,ttl:86400,now:()=>now});
  await broker.put(scope,'provider-secret');
  now+=12*60*60*1000;
  const renewed=await broker.get(scope);
  assert.equal(renewed.secret,'provider-secret');
  assert.equal(renewed.ttlSeconds,86400);
  assert.equal((await broker.inspect(scope)).ttlSeconds,86400);
});

test('session inspection does not renew, and disconnect deletes immediately',async()=>{
  let now=1000;
  const client=fakeRedis({now:()=>now});
  const broker=createCredentialBroker({client,ttl:86400,now:()=>now});
  await broker.put(scope,'provider-secret');
  now+=1000;
  const inspected=await broker.inspect(scope);
  assert.equal(inspected.ttlSeconds,86399);
  assert.equal(await broker.remove(scope),1);
  assert.equal(await broker.inspect(scope),null);
});

test('credential broker rejects invalid scope and invalid credential values',async()=>{
  const broker=createCredentialBroker({client:fakeRedis()});
  await assert.rejects(()=>broker.put({workspaceId:'not-a-workspace',connectionId:scope.connectionId},'secret'),{code:'INVALID_CREDENTIAL_SCOPE'});
  await assert.rejects(()=>broker.put(scope,''),{code:'INVALID_CREDENTIAL'});
});

test('volatile store verification rejects Redis snapshots and append-only persistence',async()=>{
  await assertVolatileCredentialStore(fakeRedis({save:'900 1'})).then(()=>assert.fail('snapshot persistence must be rejected'),error=>assert.equal(error.code,'CREDENTIAL_BROKER_UNAVAILABLE'));
  await assertVolatileCredentialStore(fakeRedis({appendonly:'yes'})).then(()=>assert.fail('AOF persistence must be rejected'),error=>assert.equal(error.code,'CREDENTIAL_BROKER_UNAVAILABLE'));
  await assertVolatileCredentialStore(fakeRedis({evictionPolicy:'allkeys-lru'})).then(()=>assert.fail('eviction must be rejected'),error=>assert.equal(error.code,'CREDENTIAL_BROKER_UNAVAILABLE'));
  await assertVolatileCredentialStore(fakeRedis({slowlogThreshold:'10000'})).then(()=>assert.fail('slowlog must be disabled'),error=>assert.equal(error.code,'CREDENTIAL_BROKER_UNAVAILABLE'));
  await assert.doesNotReject(()=>assertVolatileCredentialStore(fakeRedis()));
});
