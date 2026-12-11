import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProviderTelemetry,selectProviderRoute} from '../src/lib/provider-routing.js';

const model=(id,overrides={})=>({
  id,name:id,tier:'balanced',capabilities:['reasoning'],enabled:true,
  inputCostPer1M:1,outputCostPer1M:2,...overrides
});
const provider=(id,models=[model(id)],overrides={})=>({
  id,name:id,status:'connected',enabled:true,models,...overrides
});

test('provider telemetry uses only completed and failed task observations',()=>{
  const telemetry=buildProviderTelemetry([
    {createdAt:'2026-12-11T10:00:00Z',tasks:[
      {providerId:'p1',status:'completed',latencyMs:800},
      {providerId:'p1',status:'failed',errorCode:'PROVIDER_RATE_LIMITED',latencyMs:null},
      {providerId:'p2',status:'running',latencyMs:300}
    ]}
  ],{now:Date.parse('2026-12-11T10:00:30Z')});
  assert.equal(telemetry.p1.sampleCount,2);
  assert.equal(telemetry.p1.successRate,0.5);
  assert.equal(telemetry.p1.averageLatencyMs,800);
  assert.equal(telemetry.p1.rateLimited,true);
  assert.equal(telemetry.p2,undefined);
});

test('routing avoids a provider during its recent rate-limit cooldown',()=>{
  const providers=[provider('limited'),provider('healthy')];
  const telemetry={
    limited:{sampleCount:1,successRate:0,averageLatencyMs:null,rateLimited:true},
    healthy:{sampleCount:4,successRate:1,averageLatencyMs:900,rateLimited:false}
  };
  const route=selectProviderRoute({providers,providerTelemetry:telemetry,now:1000});
  assert.equal(route.provider.id,'healthy');
});

test('pinned preferences do not bypass a recent rate-limit cooldown',()=>{
  const route=selectProviderRoute({
    providers:[provider('p1')],
    agent:{preferredProviderId:'p1',preferredModelId:'p1'},
    providerTelemetry:{p1:{rateLimited:true}}
  });
  assert.equal(route,null);
});

test('recent success and latency improve route ranking when enough samples exist',()=>{
  const providers=[provider('slow'),provider('healthy')];
  const route=selectProviderRoute({
    providers,
    providerTelemetry:{
      slow:{sampleCount:5,successRate:0.6,averageLatencyMs:28000,consecutiveFailures:0},
      healthy:{sampleCount:5,successRate:1,averageLatencyMs:700,consecutiveFailures:0}
    }
  });
  assert.equal(route.provider.id,'healthy');
  assert.match(route.reason,/100% recent success/);
  assert.match(route.reason,/700 ms avg latency/);
});

test('unknown model pricing is not treated as free by cost routing',()=>{
  const route=selectProviderRoute({
    providers:[
      provider('unknown',[model('unknown',{inputCostPer1M:null,outputCostPer1M:null})]),
      provider('free',[model('free',{inputCostPer1M:0,outputCostPer1M:0})])
    ],
    routingStrategy:'cost'
  });
  assert.equal(route.provider.id,'free');
});

test('routing remains usable without historical telemetry',()=>{
  const route=selectProviderRoute({providers:[provider('p1')]});
  assert.equal(route.provider.id,'p1');
});

test('disabled, disconnected and excluded providers are not eligible',()=>{
  const route=selectProviderRoute({
    providers:[
      provider('disabled',undefined,{enabled:false}),
      provider('offline',undefined,{status:'needs_reconnect'}),
      provider('excluded')
    ],
    excludeProviderIds:['excluded']
  });
  assert.equal(route,null);
});


import { buildFallbackRoutes } from '../src/lib/provider-routing.js';

test('fallback routes are distinct connected providers with server-vault IDs', () => {
  const providers = [
    { id: 'a', serverConnectionId: 'connection-a', typeId: 'openai', name: 'A', enabled: true, status: 'connected', models: [{ id: 'm-a', enabled: true, tier: 'balanced', capabilities: ['coding'] }] },
    { id: 'b', serverConnectionId: 'connection-b', typeId: 'anthropic', name: 'B', enabled: true, status: 'connected', models: [{ id: 'm-b', enabled: true, tier: 'balanced', capabilities: ['coding'] }] },
    { id: 'c', serverConnectionId: 'connection-c', typeId: 'gemini', name: 'C', enabled: true, status: 'connected', models: [{ id: 'm-c', enabled: true, tier: 'balanced', capabilities: ['coding'] }] }
  ];
  const routes = buildFallbackRoutes({ providers, task: { requiredCapabilities: ['coding'] }, primaryProviderId: 'a', maxFallbacks: 2 });
  assert.equal(routes.length, 2);
  assert.deepEqual(routes.map((route) => route.providerConnectionId), ['connection-b', 'connection-c']);
  assert.equal(new Set(routes.map((route) => route.providerConnectionId)).size, 2);
});

test('fallback routes never include disconnected or rate-limited providers', () => {
  const providers = [
    { id: 'a', serverConnectionId: 'connection-a', enabled: true, status: 'connected', models: [{ id: 'm-a', enabled: true }] },
    { id: 'b', serverConnectionId: 'connection-b', enabled: true, status: 'disconnected', models: [{ id: 'm-b', enabled: true }] }
  ];
  const routes = buildFallbackRoutes({ providers, primaryProviderId: 'a', providerTelemetry: { b: { rateLimited: true } } });
  assert.deepEqual(routes, []);
});
