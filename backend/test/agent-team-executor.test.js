import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAgentTeamExecutor,
  evaluateAgentConsensus,
  normalizeAgentCritique
} from '../src/workers/agent-team-executor.js';

const member = (role) => ({
  providerConnectionId: 'provider-' + role,
  modelId: 'model-' + role,
  instructions: 'Follow the assigned role.'
});

const config = (overrides = {}) => ({
  planner: member('planner'),
  executor: member('executor'),
  critics: [member('critic-a'), member('critic-b')],
  synthesizer: member('synthesizer'),
  arbiter: member('arbiter'),
  maxRounds: 1,
  ...overrides
});

test('consensus requires a strict majority and no blocking objections', () => {
  const result = evaluateAgentConsensus([
    { valid: true, verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] },
    { valid: true, verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] },
    { valid: true, verdict: 'revise', blocking: true, objections: ['Missing validation'], evidenceGaps: [] }
  ]);
  assert.equal(result.reached, false);
  assert.equal(result.acceptedVotes, 2);
  assert.equal(result.blockingReviews, 1);
  assert.deepEqual(result.objections, ['Missing validation']);
});

test('invalid critic output fails closed as a blocking review', () => {
  const review = normalizeAgentCritique({ text: 'I think it looks good.' });
  assert.equal(review.valid, false);
  assert.equal(review.blocking, true);
  assert.equal(evaluateAgentConsensus([review]).reached, false);
});

test('agent team runs planner, executor, parallel critics and synthesizer without arbitration on consensus', async () => {
  const calls = [];
  const executeMember = async ({ role, callIndex }) => {
    calls.push({ role, callIndex });
    if (role.startsWith('critic-')) {
      return { text: JSON.stringify({ verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] }), provider: 'openai', model: role };
    }
    return { text: role + ' result', provider: 'openai', model: role, latencyMs: 12 };
  };
  const execute = createAgentTeamExecutor({ executeMember });
  const result = await execute({
    userId: 'user-1',
    workspaceId: 'workspace-1',
    runId: 'run-1',
    task: { id: 'task-1', title: 'Build a report', instructions: 'Use the source material.', dependencyResults: [{ text: 'source' }] },
    input: { agentTeam: config(), sharedContext: 'Project constraints' }
  });
  assert.equal(result.provider, 'agent_team');
  assert.equal(result.team.consensus.reached, true);
  assert.equal(result.team.arbitrationUsed, false);
  assert.equal(result.text, 'synthesizer result');
  assert.deepEqual(calls.map((call) => call.role), ['planner', 'executor', 'critic-1', 'critic-2', 'synthesizer']);
  assert.equal(new Set(calls.map((call) => call.callIndex)).size, calls.length);
});

test('agent team revises work and invokes arbiter when critics do not reach consensus', async () => {
  const calls = [];
  let criticRound = 0;
  const executeMember = async ({ role, callIndex }) => {
    calls.push({ role, callIndex });
    if (role.startsWith('critic-')) {
      const verdict = role === 'critic-2' || criticRound === 0 ? 'revise' : 'accept';
      if (role === 'critic-2') criticRound += 1;
      return { text: JSON.stringify({
        verdict,
        blocking: verdict === 'revise',
        objections: verdict === 'revise' ? ['Add an explicit validation result.'] : [],
        evidenceGaps: []
      }) };
    }
    return { text: role + ' result', provider: 'anthropic', model: role };
  };
  const execute = createAgentTeamExecutor({ executeMember });
  const result = await execute({
    userId: 'user-1',
    workspaceId: 'workspace-1',
    runId: 'run-1',
    task: { id: 'task-1', title: 'Validate a build', instructions: 'Verify the output.' },
    input: { agentTeam: config({ maxRounds: 1 }) }
  });
  assert.equal(result.team.arbitrationUsed, true);
  assert.equal(calls.some((call) => call.role === 'executor-revision'), true);
  assert.equal(calls.some((call) => call.role === 'arbiter'), true);
  assert.equal(calls.at(-1).role, 'synthesizer');
  assert.equal(new Set(calls.map((call) => call.callIndex)).size, calls.length);
});

test('agent team enforces shared context and call bounds', async () => {
  const execute = createAgentTeamExecutor({ executeMember: async () => ({ text: 'ok' }) });
  await assert.rejects(() => execute({
    task: { id: 'task-1', title: 'Bounded task' },
    input: { sharedContext: 'x'.repeat(40001), agentTeam: config() }
  }), { code: 'AGENT_TEAM_CONTEXT_TOO_LARGE' });
});

test('compound agent team stops before starting another role after cancellation', async () => {
  const controller = new AbortController();
  const calls = [];
  const execute = createAgentTeamExecutor({
    executeMember: async ({ role }) => {
      calls.push(role);
      if (role === 'planner') controller.abort();
      return { text: role + ' result' };
    }
  });
  await assert.rejects(() => execute({
    task: { id: 'task-1', title: 'Cancelled team task' },
    input: { agentTeam: config() },
    signal: controller.signal
  }), { code: 'TASK_CANCELLED' });
  assert.deepEqual(calls, ['planner']);
});

test('majority consensus can accept non-blocking critique while preserving objections', () => {
  const result = evaluateAgentConsensus([
    { valid: true, verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] },
    { valid: true, verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] },
    { valid: true, verdict: 'revise', blocking: false, objections: ['Consider a clearer explanation.'], evidenceGaps: [] }
  ]);
  assert.equal(result.reached, true);
  assert.equal(result.acceptedVotes, 2);
  assert.equal(result.blockingReviews, 0);
  assert.deepEqual(result.objections, ['Consider a clearer explanation.']);
});


test('parallel critic failure is isolated, recorded, and cannot silently accept consensus', async () => {
  const calls = [];
  const progress = [];
  const execute = createAgentTeamExecutor({
    emitProgress: async (event) => progress.push(event),
    executeMember: async ({ role, callIndex }) => {
      calls.push({ role, callIndex });
      if (role === 'critic-1') {
        const error = new Error('provider unavailable');
        error.code = 'PROVIDER_UPSTREAM_ERROR';
        throw error;
      }
      if (role === 'critic-2') {
        return { text: JSON.stringify({ verdict: 'accept', blocking: false, objections: [], evidenceGaps: [] }) };
      }
      return { text: role + ' result' };
    }
  });
  const result = await execute({
    userId: 'user-1',
    workspaceId: 'workspace-1',
    runId: 'run-1',
    task: { id: 'task-1', title: 'Review resilient execution' },
    input: { agentTeam: config({ maxRounds: 0 }) }
  });
  assert.equal(calls.some((call) => call.role === 'critic-1'), true);
  assert.equal(calls.some((call) => call.role === 'critic-2'), true);
  assert.equal(result.team.consensus.reached, false);
  assert.equal(result.team.arbitrationUsed, true);
  assert.equal(result.team.calls.find((call) => call.role === 'critic-1').failed, true);
  assert.equal(result.team.calls.find((call) => call.role === 'critic-1').failureCode, 'PROVIDER_UPSTREAM_ERROR');
  assert.equal(progress.some((event) => event.stage === 'critic-1' && event.status === 'failed'), true);
  const failedStage = progress.find((event) => event.stage === 'critic-1' && event.status === 'failed');
  assert.equal(failedStage.callIndex, 2);
  assert.equal(failedStage.providerConnectionId, 'provider-critic-a');
  assert.equal(failedStage.modelId, 'model-critic-a');
  assert.equal(Object.hasOwn(failedStage, 'prompt'), false);
  assert.equal(calls.at(-1).role, 'synthesizer');
});


test('agent team passes structured handoffs between planner, executor, critics and synthesizer',async()=>{
  const prompts=[];
  const execute=createAgentTeamExecutor({
    executeMember:async({role,prompt})=>{
      prompts.push({role,prompt});
      if(role.startsWith('critic-')) return {text:JSON.stringify({verdict:'accept',blocking:false,objections:[],evidenceGaps:[]})};
      return {
        text:role+' result',
        handoff:role==='planner'?'{"version":1,"summary":"planner note"}':role==='executor'?'{"version":1,"summary":"executor note"}':null
      };
    }
  });
  await execute({
    userId:'user-1',workspaceId:'workspace-1',runId:'run-1',
    task:{id:'task-handoff',title:'Handoff test',instructions:'Preserve reusable decisions.'},
    input:{agentTeam:config(),sharedContext:'Bounded project context'}
  });
  const executor=prompts.find(item=>item.role==='executor');
  const critic=prompts.find(item=>item.role==='critic-1');
  const synthesizer=prompts.find(item=>item.role==='synthesizer');
  assert.ok(executor.prompt.includes('Planner handoff: {"version":1,"summary":"planner note"}'));
  assert.ok(critic.prompt.includes('Executor handoff: {"version":1,"summary":"executor note"}'));
  assert.match(synthesizer.prompt,/Planner handoff:/);
  assert.match(synthesizer.prompt,/Executor handoff:/);
});


test('critic evidence and confidence are normalized and dissent remains explicit',()=>{
  const review=normalizeAgentCritique({text:JSON.stringify({
    verdict:'revise',blocking:false,confidence:1.7,
    evidence:['src/auth.js','test/auth.test.js'],
    objections:['Token expiry is not covered.'],evidenceGaps:['No expiry test']
  })});
  assert.equal(review.confidence,1);
  assert.deepEqual(review.evidence,['src/auth.js','test/auth.test.js']);
  const result=evaluateAgentConsensus([
    {...review,confidence:0.9},
    {valid:true,verdict:'accept',blocking:false,objections:[],evidenceGaps:[],evidence:['docs/security.md'],confidence:0.8},
    {valid:true,verdict:'accept',blocking:false,objections:[],evidenceGaps:[],evidence:[],confidence:0.7}
  ]);
  assert.equal(result.reached,true);
  assert.equal(result.evidenceReviews,2);
  assert.equal(result.evidenceCoverage,0.667);
  assert.equal(result.meanConfidence,0.8);
  assert.equal(result.dissent.length,1);
  assert.equal(result.dissent[0].verdict,'revise');
});

test('consensus reports insufficient evidence coverage without inventing a blocker',()=>{
  const result=evaluateAgentConsensus([
    {valid:true,verdict:'accept',blocking:false,objections:[],evidenceGaps:[]},
    {valid:true,verdict:'accept',blocking:false,objections:[],evidenceGaps:[]}
  ]);
  assert.equal(result.reached,true);
  assert.equal(result.evidenceCoverage,0);
  assert.equal(result.decision,'majority_accepted_with_no_blockers');
});
 
test('an accepted critic review with an explicit evidence gap blocks consensus',()=>{
  const review=normalizeAgentCritique({text:JSON.stringify({
    verdict:'accept',blocking:false,objections:[],evidenceGaps:['No reproducible test result'],
    evidence:['src/worker.js']
  })});
  assert.equal(review.valid,true);
  assert.equal(review.blocking,true);
  const result=evaluateAgentConsensus([
    review,
    {valid:true,verdict:'accept',blocking:false,objections:[],evidenceGaps:[],evidence:['test/worker.test.js']}
  ]);
  assert.equal(result.reached,false);
  assert.equal(result.acceptedVotes,2);
  assert.equal(result.blockingReviews,1);
  assert.deepEqual(result.evidenceGaps,['No reproducible test result']);
});
