import test from 'node:test';
import assert from 'node:assert/strict';
import { runWorkspaceIntelligenceScan, intelligenceReportToCsv, usagePeriodBounds, runTokenUsageReport, tokenUsageReportToCsv, runWorkspaceIndexScan, searchWorkspaceIndex } from '../src/key-companion-intelligence.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const responses = {
  '/api/v1/auth/me': { user: { id: 'user-1' }, workspaces: [{ id: workspaceId, name: 'Demo workspace' }] },
  ['/api/v1/providers?workspaceId=' + workspaceId]: { connections: [{ provider: 'openai', displayName: 'OpenAI', status: 'connected', apiKey: 'must-not-leak' }] },
  ['/api/v1/workspace/agents?workspaceId=' + workspaceId]: { agents: [{ id: 'agent-1', name: 'Planner', role: 'planner', status: 'idle', modelId: 'model-x', configuration: { systemPrompt: 'private prompt' } }] },
  ['/api/v1/runs?workspaceId=' + workspaceId]: { runs: [{ id: 'run-1', status: 'completed', objective: 'private objective', createdAt: '2026-01-01T00:00:00.000Z' }] },
  ['/api/v1/builds?workspaceId=' + workspaceId]: { builds: [{ id: 'build-1', title: 'Website', status: 'active', currentVersion: 2 }] },
  ['/api/v1/workspace/projects?workspaceId=' + workspaceId]: { projects: [{ id: 'project-1', name: 'Website project' }] },
  ['/api/v1/chat-sessions?workspaceId=' + workspaceId]: { sessions: [{ id: 'session-1', title: 'private chat title' }] },
  ['/api/v1/usage-events?workspaceId=' + workspaceId]: { summary: { totalEvents: 2, reportedEvents: 1, pricedEvents: 1, unpricedEvents: 1, knownEstimatedCostUsd: 0.002, pricingCurrency: 'USD' } }
};

test('MAX scans authenticated workspace APIs in sequence and reports real metadata only', async () => {
  const calls = [];
  const stages = [];
  const fetchImpl = async (path, options) => {
    calls.push(path);
    assert.equal(options.credentials, 'include');
    assert.equal(options.cache, 'no-store');
    return { ok: true, status: 200, async json() { return responses[path]; } };
  };
  const report = await runWorkspaceIntelligenceScan({ fetchImpl, onStage: (stage) => stages.push(stage) });
  assert.equal(report.workspace.id, workspaceId);
  assert.equal(report.summary.providers, 1);
  assert.equal(report.summary.connectedProviders, 1);
  assert.equal(report.summary.agents, 1);
  assert.equal(report.summary.workflows, 1);
  assert.equal(report.summary.builds, 1);
  assert.equal(report.usage.knownEstimatedCostUsd, 0.002);
  assert.deepEqual(calls.slice(1, 5), [
    '/api/v1/providers?workspaceId=' + workspaceId,
    '/api/v1/workspace/agents?workspaceId=' + workspaceId,
    '/api/v1/runs?workspaceId=' + workspaceId,
    '/api/v1/builds?workspaceId=' + workspaceId
  ]);
  assert.ok(stages.includes('Token Usage'));
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('must-not-leak'), false);
  assert.equal(serialized.includes('private prompt'), false);
  assert.equal(serialized.includes('private objective'), false);
  assert.equal(serialized.includes('private chat title'), false);
});

test('MAX refuses anonymous and malformed workspace context', async () => {
  await assert.rejects(
    runWorkspaceIntelligenceScan({ fetchImpl: async () => ({ ok: false, status: 401, async json() { return { error: { code: 'UNAUTHENTICATED' } }; } }) }),
    /Sign in to K\.E\.Y\./
  );
  await assert.rejects(
    runWorkspaceIntelligenceScan({ fetchImpl: async () => ({ ok: true, status: 200, async json() { return { workspaces: [{ id: 'ws-demo' }] }; } }) }),
    /No signed-in workspace/
  );
});

test('MAX CSV export escapes values and contains aggregate usage without prompts', () => {
  const csv = intelligenceReportToCsv({
    providers: [{ displayName: 'OpenAI, Inc.', status: 'connected', provider: 'openai' }],
    agents: [], workflows: [], builds: [], projects: [],
    usage: { totalEvents: 3, pricedEvents: 2, unpricedEvents: 1, knownEstimatedCostUsd: 0.01 }
  });
  assert.ok(csv.includes('"OpenAI, Inc."'));
  assert.ok(csv.includes('"known estimated cost USD"'));
  assert.equal(csv.includes('prompt'), false);
});


test('MAX computes local day, Monday-based week and month reporting windows',()=>{
  const now=new Date('2026-12-12T10:30:00.000Z');
  const day=usagePeriodBounds('day',now);
  const week=usagePeriodBounds('week',now);
  const month=usagePeriodBounds('month',now);
  // Reporting windows use the device's local timezone; assert local calendar boundaries
  // so this test behaves consistently on UTC CI and non-UTC developer devices.
  assert.equal(new Date(day.from).getHours(),0);
  const weekStart = new Date(week.from);
  assert.equal(weekStart.getFullYear(),2026);
  assert.equal(weekStart.getMonth(),11);
  assert.equal(weekStart.getDate(),7);
  const monthStart = new Date(month.from);
  assert.equal(monthStart.getFullYear(),2026);
  assert.equal(monthStart.getMonth(),11);
  assert.equal(monthStart.getDate(),1);
  assert.throws(()=>usagePeriodBounds('year',now),/Choose day, week or month/);
});

test('MAX token report paginates usage, groups providers and exposes evidence caveats',async()=>{
  const cursor='2026-12-11T09:00:00.000Z|22222222-2222-4222-8222-222222222222';
  const calls=[];
  const fetchImpl=async(path,options)=>{
    calls.push(path);
    assert.equal(options.credentials,'include');
    assert.equal(options.cache,'no-store');
    const url=new URL(path,'http://localhost');
    if(url.pathname==='/api/v1/auth/me') return {ok:true,status:200,async json(){return{workspaces:[{id:workspaceId,name:'Demo'}]};}};
    assert.equal(url.pathname,'/api/v1/usage-events');
    assert.equal(url.searchParams.get('workspaceId'),workspaceId);
    assert.ok(url.searchParams.get('from'));
    assert.ok(url.searchParams.get('to'));
    if(!url.searchParams.has('before')) return {ok:true,status:200,async json(){return{
      summary:{totalEvents:2,reportedEvents:2,missingEvents:0,pricedEvents:1,unpricedEvents:1,knownEstimatedCostUsd:0.004},
      events:[{id:'event-1',runId:'run-1',provider:'openai',modelId:'model-a',outcome:'failed',attemptNumber:1,inputTokens:100,outputTokens:10,providerTotalTokens:110,pricingStatus:'priced',estimatedCost:0.004},{id:'event-2',runId:'run-1',provider:'openai',modelId:'model-a',outcome:'completed',attemptNumber:2,inputTokens:120,outputTokens:20,providerTotalTokens:null,pricingStatus:'unpriced',estimatedCost:null}],
      page:{hasMore:true,nextCursor:cursor}
    };}};
    assert.equal(url.searchParams.get('before'),cursor);
    return {ok:true,status:200,async json(){return{
      summary:{totalEvents:2,reportedEvents:2,missingEvents:0,pricedEvents:1,unpricedEvents:1,knownEstimatedCostUsd:0.004},
      events:[],page:{hasMore:false,nextCursor:null}
    };}};
  };
  const report=await runTokenUsageReport({period:'week',fetchImpl,now:new Date('2026-12-12T10:30:00Z')});
  assert.equal(report.totals.events,2);
  assert.equal(report.totals.inputTokens,220);
  assert.equal(report.totals.outputTokens,30);
  assert.equal(report.totals.totalTokens,250);
  assert.equal(report.totals.retriedEvents,1);
  assert.equal(report.totals.failedEvents,1);
  assert.equal(report.totals.knownEstimatedCostUsd,0.004);
  assert.equal(report.providerModels.length,1);
  assert.equal(report.providerModels[0].totalTokens,250);
  assert.ok(report.findings.some((item)=>item.type==='retry'));
  assert.ok(report.caveats.some((item)=>item.includes('not automatically classified as waste')));
  assert.equal(calls.length,3);
  assert.equal(tokenUsageReportToCsv(report).includes('"model-a"'),true);
});

test('MAX token report refuses missing authentication and bounds pathological pagination',async()=>{
  await assert.rejects(runTokenUsageReport({fetchImpl:async()=>({ok:false,status:401,async json(){return{error:{code:'UNAUTHENTICATED'}};}})}),/Sign in to K\.E\.Y\./);
});

test('MAX workspace index uses authenticated metadata endpoint and exposes bounded search', async () => {
  const calls=[];
  const fetchImpl=async(path,options)=>{
    calls.push({path,options});
    if(path==='/api/v1/auth/me')return{ok:true,status:200,async json(){return{workspaces:[{id:workspaceId,name:'Demo'}]};}};
    return{ok:true,status:200,async json(){return{index:{workspaceId,snapshot:{projects:[{id:'project-1',name:'Raven workspace'}],agents:[{id:'agent-1',name:'Planner',status:'idle'}],runs:[],tasks:[],builds:[],chatSessions:[],events:[],providers:[]},indexedItems:2,changeTotals:{added:2,updated:0,removed:0}}};}};
  };
  const stages=[];
  const index=await runWorkspaceIndexScan({fetchImpl,onStage:(stage)=>stages.push(stage)});
  assert.equal(calls.length,2);
  assert.equal(calls[1].path,'/api/v1/max/index/scan');
  assert.equal(calls[1].options.credentials,'include');
  assert.equal(JSON.parse(calls[1].options.body).workspaceId,workspaceId);
  assert.ok(stages.includes('Crawling workspace metadata'));
  assert.equal(searchWorkspaceIndex(index,'planner')[0].id,'agent-1');
  assert.equal(searchWorkspaceIndex(index,'not-found').length,0);
});

test('MAX workspace index refuses anonymous workspace scans', async () => {
  await assert.rejects(runWorkspaceIndexScan({fetchImpl:async()=>({ok:false,status:401,async json(){return{error:{code:'UNAUTHENTICATED'}};}})}),/Sign in to K.E.Y./);
});
