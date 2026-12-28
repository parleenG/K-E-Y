import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAgentTelemetry,rankSpecialistAgents,selectAgentTeamRoles,selectDiverseAgentsByRole} from '../src/workers/agent-router.js';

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

test('cost strategy never overrides capability-fit evidence with price alone',()=>{
 const agents=[
  agent('unknown','p1','m1',['coding']),
  agent('priced','p2','m2',['coding'],{input_usd_per_million:0.2,output_usd_per_million:0.4}),
  agent('free','p3','m3',['coding'],{input_usd_per_million:0,output_usd_per_million:0})
 ];
 const result=rankSpecialistAgents(agents,{requiredCapabilities:['coding'],routingStrategy:'cost'});
 assert.equal(result.selected.agent.id,'free');
 assert.equal(result.candidates.find(item=>item.agent.id==='unknown').knownCost,false);
});

test('runtime success history never promotes a weaker capability match',()=>{
 const agents=[
  agent('broad','p1','model-broad',['coding'],{input_usd_per_million:0,output_usd_per_million:0}),
  agent('specialist','p2','model-specialist',['coding','debugging'],{input_usd_per_million:20,output_usd_per_million:40})
 ];
 const result=rankSpecialistAgents(agents,{
  requiredCapabilities:['coding','debugging'],
  routingStrategy:'cost',
  telemetry:{
   'p1::model-broad':{sampleCount:12,successRate:1,averageLatencyMs:100,consecutiveFailures:0},
   'p2::model-specialist':{sampleCount:12,successRate:0.1,averageLatencyMs:30000,consecutiveFailures:8}
  }
 });
 assert.equal(result.selected.agent.id,'specialist');
});

test('fallback agents are distinct provider connections and limited to three',()=>{
 const agents=Array.from({length:6},(_,i)=>agent('a'+i,'p'+Math.floor(i/2),'m'+i,['analysis']));
 const result=rankSpecialistAgents(agents,{requiredCapabilities:['analysis'],maxFallbacks:3});
 assert.equal(result.fallbackAgents.length,2);
 assert.equal(new Set([result.selected.agent.provider_connection_id,...result.fallbackAgents.map(item=>item.provider_connection_id)]).size,3);
});


test('critic selection prefers independent providers and models over repeated same-model votes',()=>{
 const critics=[
  {...agent('c1','p1','model-a',[]),role:'critic'},
  {...agent('c2','p1','model-b',[]),role:'critic'},
  {...agent('c3','p2','model-c',[]),role:'critic'},
  {...agent('c4','p3','model-d',[]),role:'critic'}
 ];
 const selected=selectDiverseAgentsByRole(critics,{role:'critic',limit:3});
 assert.deepEqual(selected.map(item=>item.id),['c1','c3','c4']);
 assert.equal(new Set(selected.map(item=>item.provider_connection_id)).size,3);
 assert.equal(new Set(selected.map(item=>item.model_id)).size,3);
});

test('critic selection ignores past success rates and excludes rate-limited models',()=>{
 const critics=[
  {...agent('a-unhealthy','p1','model-a',[]),role:'critic'},
  {...agent('z-healthy','p2','model-b',[]),role:'critic'},
  {...agent('m-limited','p3','model-c',[]),role:'critic'}
 ];
 const selected=selectDiverseAgentsByRole(critics,{
  role:'critic',limit:3,
  telemetry:{
   'p1::model-a':{sampleCount:5,successRate:0.2,consecutiveFailures:3,averageLatencyMs:25000},
   'p2::model-b':{sampleCount:5,successRate:1,consecutiveFailures:0,averageLatencyMs:800},
   'p3::model-c':{rateLimited:true}
  }
 });
 assert.deepEqual(selected.map(item=>item.id),['a-unhealthy','z-healthy']);
});

test('critic selection relaxes provider diversity only when the pool requires it',()=>{
 const critics=[
  {...agent('c1','p1','model-a',[]),role:'critic'},
  {...agent('c2','p1','model-b',[]),role:'critic'}
 ];
 const selected=selectDiverseAgentsByRole(critics,{role:'critic',limit:3});
 assert.deepEqual(selected.map(item=>item.id),['c1','c2']);
});


test('core team roles ignore historical performance and preserve provider diversity',()=>{
 const agents=[
  {...agent('planner-a','p1','model-a',[]),role:'planner'},
  {...agent('planner-z','p2','model-b',[]),role:'planner'},
  {...agent('executor-a','p3','model-c',[]),role:'executor'},
  {...agent('executor-z','p4','model-f',[]),role:'executor'},
  {...agent('synth','p4','model-d',[]),role:'synthesizer'},
  {...agent('arbiter','p5','model-e',[]),role:'arbiter'}
 ];
 const selected=selectAgentTeamRoles(agents,{telemetry:{
  'p1::model-a':{sampleCount:6,successRate:0.2,consecutiveFailures:3,averageLatencyMs:25000},
  'p2::model-b':{sampleCount:6,successRate:1,consecutiveFailures:0,averageLatencyMs:700},
  'p3::model-c':{sampleCount:6,successRate:0.95,consecutiveFailures:0,averageLatencyMs:900}
 }});
 assert.deepEqual(
  [selected.planner.id,selected.executor.id,selected.synthesizer.id,selected.arbiter.id],
  ['planner-a','executor-a','synth','arbiter']
 );
 const members=Object.values(selected);
 assert.equal(new Set(members.map(item=>item.provider_connection_id)).size,4);
 assert.equal(new Set(members.map(item=>item.model_id)).size,4);
});

test('core team role selection excludes rate-limited routes and reports missing roles',()=>{
 const agents=[
  {...agent('limited-planner','p1','model-a',[]),role:'planner'},
  {...agent('executor','p2','model-b',[]),role:'executor'}
 ];
 const selected=selectAgentTeamRoles(agents,{telemetry:{'p1::model-a':{rateLimited:true}}});
 assert.equal(selected.planner,null);
 assert.equal(selected.executor.id,'executor');
 assert.equal(selected.synthesizer,null);
 assert.equal(selected.arbiter,null);
});

test('core team role selection relaxes provider diversity only when required',()=>{
 const agents=[
  {...agent('planner','p1','model-a',[]),role:'planner'},
  {...agent('executor','p1','model-b',[]),role:'executor'},
  {...agent('synth','p1','model-c',[]),role:'synthesizer'},
  {...agent('arbiter','p1','model-d',[]),role:'arbiter'}
 ];
 const selected=selectAgentTeamRoles(agents);
 assert.equal(Object.values(selected).filter(Boolean).length,4);
 assert.equal(new Set(Object.values(selected).map(item=>item.model_id)).size,4);
});
