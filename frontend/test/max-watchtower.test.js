import test from 'node:test';
import assert from 'node:assert/strict';
import { runWatchtowerReview } from '../src/key-companion-intelligence.js';

const workspaceId='11111111-1111-4111-8111-111111111111';

test('MAX Watchtower reports only observed rate limits, failed runs and bounded agent activity',async()=>{
  const calls=[];
  const now=new Date('2026-12-12T12:00:00.000Z');
  const fetchImpl=async(path,options={})=>{
    calls.push({path,options});
    if(path==='/api/v1/auth/me') return {ok:true,status:200,async json(){return{workspaces:[{id:workspaceId,name:'Test'}]};}};
    if(path==='/api/v1/max/index/scan') return {ok:true,status:200,async json(){return{index:{
      lastIndexedAt:'2026-12-12T11:00:00.000Z',
      snapshot:{
        providers:[{id:'p1',provider:'openai',status:'connected'}],
        agents:[{id:'a1',name:'Planner',status:'idle'},{id:'a2',name:'Builder',status:'idle'}],
        tasks:[{id:'t1',assignedAgentId:'a1',updatedAt:'2026-12-12T10:00:00.000Z'},{id:'t2',assignedAgentId:'a2',updatedAt:'2026-11-01T10:00:00.000Z'}],
        runs:[{id:'r1',status:'failed',updatedAt:'2026-12-11T10:00:00.000Z'},{id:'r2',status:'completed'}]
      }
    }};}};
    assert.ok(path.startsWith('/api/v1/usage-events?'));
    assert.equal(options.credentials,'include');
    return {ok:true,status:200,async json(){return{summary:{totalEvents:2},events:[
      {provider:'openai',httpStatus:429,errorCode:'RATE_LIMIT',startedAt:'2026-12-11T09:00:00.000Z'},
      {provider:'openai',httpStatus:500,errorCode:'UPSTREAM_ERROR',startedAt:'2026-12-11T08:00:00.000Z'}
    ]};}};
  };
  const report=await runWatchtowerReview({fetchImpl,now});
  assert.equal(report.providers[0].observedRateLimits,1);
  assert.equal(report.providers[0].quotaVisibility,'unavailable');
  assert.equal(report.failedWorkflows.length,1);
  assert.equal(report.agents.find((item)=>item.id==='a1').activitySignal,'recent');
  assert.equal(report.agents.find((item)=>item.id==='a2').activitySignal,'no_recent_activity');
  assert.equal(report.quota.status,'unavailable');
  assert.ok(report.findings.some((item)=>item.type==='provider_rate_limit'));
  assert.ok(report.findings.some((item)=>item.type==='failed_workflows'));
  assert.equal(JSON.stringify(report).includes('remainingQuota'),false);
  assert.equal(calls.length,3);
});

test('MAX Watchtower does not invent rate limits or warnings when telemetry is absent',async()=>{
  const fetchImpl=async(path)=>{
    if(path==='/api/v1/auth/me') return {ok:true,status:200,async json(){return{workspaces:[{id:workspaceId}]};}};
    if(path==='/api/v1/max/index/scan') return {ok:true,status:200,async json(){return{index:{snapshot:{providers:[],agents:[],tasks:[],runs:[{id:'old-failure',status:'failed',updatedAt:'2026-10-01T00:00:00.000Z'}]}}};}};
    return {ok:true,status:200,async json(){return{events:[],summary:{totalEvents:0}};}};
  };
  const report=await runWatchtowerReview({fetchImpl,now:new Date('2026-12-12T12:00:00Z')});
  assert.equal(report.findings.filter((item)=>item.severity==='warning').length,0);
  assert.equal(report.providers.length,0);
  assert.equal(report.failedWorkflows.length,0);
  assert.equal(report.quota.status,'unavailable');
});

test('MAX Watchtower rejects unauthenticated access',async()=>{
  await assert.rejects(runWatchtowerReview({fetchImpl:async()=>({ok:false,status:401,async json(){return{error:{code:'UNAUTHENTICATED'}};}})}),/Sign in to K.E.Y./);
});
