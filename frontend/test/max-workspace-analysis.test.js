import test from 'node:test';
import assert from 'node:assert/strict';
import { runWorkspaceAnalysis, workspaceAnalysisToCsv } from '../src/key-companion-intelligence.js';

const workspaceId='11111111-1111-4111-8111-111111111111';
const now=new Date('2026-12-12T12:00:00.000Z');

test('MAX workspace analysis combines bounded index and usage evidence without exposing private content',async()=>{
  const fetchImpl=async(path,options={})=>{
    const url=new URL(path,'http://localhost');
    if(url.pathname==='/api/v1/auth/me') return {ok:true,status:200,async json(){return{workspaces:[{id:workspaceId,name:'Test workspace'}]};}};
    if(url.pathname==='/api/v1/max/index/scan') return {ok:true,status:200,async json(){return{index:{
      workspaceId,indexedItems:6,lastIndexedAt:now.toISOString(),completeWithinWindow:true,
      counts:{projects:1,agents:1,runs:1,tasks:2,builds:1,providers:0},
      changeTotals:{added:1,updated:2,removed:0},
      snapshot:{
        projects:[{id:'p1',name:'App'}],
        agents:[{id:'a1',name:'Builder'}],
        runs:[{id:'r1',projectId:'p1',status:'failed',updatedAt:'2026-12-11T10:00:00.000Z',objective:'private objective'}],
        tasks:[{id:'t1',assignedAgentId:'a1',status:'pending',attemptCount:3,updatedAt:'2026-12-10T10:00:00.000Z',taskKey:'secret prompt'}],
        builds:[{id:'b1',projectId:'p1',status:'failed',updatedAt:'2026-12-11T10:00:00.000Z'}],
        chatSessions:[],events:[],providers:[]
      }
    }};}};
    if(url.pathname==='/api/v1/usage-events'){
      assert.equal(url.searchParams.get('workspaceId'),workspaceId);
      return {ok:true,status:200,async json(){return{
        summary:{totalEvents:1,reportedEvents:1,pricedEvents:1,unpricedEvents:0,knownEstimatedCostUsd:0.02},
        events:[{id:'e1',provider:'openai',modelId:'m1',outcome:'failed',attemptNumber:1,inputTokens:100,outputTokens:50,providerTotalTokens:150,pricingStatus:'priced',estimatedCost:0.02}],
        page:{hasMore:false,nextCursor:null}
      };}};
    }
    throw new Error('Unexpected endpoint '+path);
  };
  const stages=[];
  const report=await runWorkspaceAnalysis({fetchImpl,now,onStage:(stage)=>stages.push(stage)});
  assert.equal(report.summary.projects,1);
  assert.equal(report.summary.failedWorkflows,1);
  assert.equal(report.summary.failedBuilds,1);
  assert.equal(report.summary.retriedTasks,1);
  assert.equal(report.summary.totalTokens,150);
  assert.ok(report.findings.some((item)=>item.type==='workflow_failures'));
  assert.ok(report.findings.some((item)=>item.type==='task_retries'));
  assert.ok(stages.includes('Analyzing provider and model usage'));
  const serialized=JSON.stringify(report);
  assert.equal(serialized.includes('private objective'),false);
  assert.equal(serialized.includes('secret prompt'),false);
  assert.equal(report.period.days,30);
});

test('MAX workspace analysis marks capped indexes and does not fabricate findings',async()=>{
  const fetchImpl=async(path)=>{
    const url=new URL(path,'http://localhost');
    if(url.pathname==='/api/v1/auth/me') return {ok:true,status:200,async json(){return{workspaces:[{id:workspaceId}]};}};
    if(url.pathname==='/api/v1/max/index/scan') return {ok:true,status:200,async json(){return{index:{
      indexedItems:500,completeWithinWindow:false,counts:{runs:500},snapshot:{projects:[],agents:[],runs:[],tasks:[],builds:[],providers:[],chatSessions:[],events:[]}
    }};}};
    return {ok:true,status:200,async json(){return{summary:{totalEvents:0,pricedEvents:0,unpricedEvents:0},events:[],page:{hasMore:false,nextCursor:null}};}};
  };
  const report=await runWorkspaceAnalysis({fetchImpl,now});
  assert.equal(report.index.completeWithinWindow,false);
  assert.ok(report.findings.some((item)=>item.type==='index_window'));
  assert.equal(report.summary.failedWorkflows,0);
  assert.equal(report.summary.staleTasks,0);
});

test('MAX workspace analysis CSV escapes project names and includes evidence summary',()=>{
  const csv=workspaceAnalysisToCsv({summary:{projects:1,workflows:2,failedWorkflows:1,staleTasks:0,failedBuilds:0,totalTokens:150,knownEstimatedCostUsd:0.02},
    projects:[{id:'p1',name:'App, "Next"',recentRuns:2,failedRuns:1,builds:1,failedBuilds:0}],
    findings:[{title:'Workflow failures',severity:'warning',detail:'One failed run'}]});
  assert.ok(csv.includes('"App, ""Next"""'));
  assert.ok(csv.includes('"known estimated cost USD"'));
  assert.ok(csv.includes('"Workflow failures"'));
});
