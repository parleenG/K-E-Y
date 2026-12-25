import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAgentTelemetry,rankSpecialistAgents} from '../src/workers/agent-router.js';

const agent=(id,provider,model,tags,extra={})=>({
 id,provider_connection_id:provider,model_id:model,capability_tags:tags,
 input_usd_per_million:null,output_usd_per_million:null,...extra
});

test('agent telemetry computes success, latency, consecutive failures and rate-limit cooldown',()=>{
 const now=Date.parse('2026-12-25T12:00:00Z');
 const telemetry=buildAgentTelemetry([
  {provider_connection_id:'p1',model_id:'m1',outcome:'failed',error_code:'PROVIDER_RATE_LIMITED',latency_ms:null,started_at:'2026-12-25T11:59:30Z'},
  {provider_connection_id:'p1',model_id:'m1',outcome:'succeeded',error_code:null,latency_ms:900,started_at:'2026-12-25T11:58:30Z'},
  {provider_connection_id:'p1',model_id:'m1',outcome:'succeeded',error_code:null,latency_ms:1100,started_at:'2026-12-25T11:57:30Z'}
 ],{now});
 const route=telemetry['p1::m1'];
 assert.equal(route.sampleCount,3);
 assert.equal(route.successRate,2/3);
 assert.equal(route.averageLatencyMs,1000);
 assert.equal(route.consecutiveFailures,1);
 assert.equal(route.rateLimited,true);
});

test('agent ranking prioritizes capability match and excludes rate-limited routes',()=>{
 const agents=[
  agent('general','p1','m1',['research']),
  agent('specialist','p2','m2',['research','analysis']),
  agent('limited','p3','m3',['research','analysis'])
 ];
 const result=rankSpecialistAgents(agents,{
  requiredCapabilities:['research','analysis'],
  telemetry:{'p3::m3':{rateLimited:true}},
  routingStrategy:'balanced'
 });
 assert.equal(result.selected.agent.id,'specialist');
 assert.deepEqual(result.fallbackAgents.map(item=>item.id),['general']);
});

test('cost routing rewards verified low prices but unknown prices are not treated as free',()=>{
 const agents=[
  agent('unknown','p1','m1',['coding']),
  agent('priced','p2','m2',['coding'],{input_usd_per_million:0.2,output_usd_per_million:0.4}),
  agent('free','p3','m3',['coding'],{input_usd_per_million:0,output_usd_per_million:0})
 ];
 const result=rankSpecialistAgents(agents,{requiredCapabilities:['coding'],routingStrategy:'cost'});
 assert.equal(result.selected.agent.id,'free');
 assert.equal(result.candidates.find(item=>item.agent.id==='unknown').knownCost,false);
});

test('fallback agents are distinct provider connections and limited to three',()=>{
 const agents=Array.from({length:6},(_,i)=>agent('a'+i,'p'+Math.floor(i/2),'m'+i,['analysis']));
 const result=rankSpecialistAgents(agents,{requiredCapabilities:['analysis'],maxFallbacks:3});
 assert.equal(result.fallbackAgents.length,2);
 assert.equal(new Set([result.selected.agent.provider_connection_id,...result.fallbackAgents.map(item=>item.provider_connection_id)]).size,3);
});
