import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAgentTeamConfig, normalizeTasks } from '../src/routes/runs.js';

const providerId = '11111111-1111-4111-8111-111111111111';
const member = (role) => ({
  providerConnectionId: providerId,
  modelId: 'model-' + role,
  instructions: 'Use evidence and report uncertainty.'
});
const validTeam = () => ({
  planner: member('planner'),
  executor: member('executor'),
  critics: [member('critic-a'), member('critic-b')],
  synthesizer: member('synthesizer'),
  arbiter: member('arbiter'),
  maxRounds: 2,
  sharedContext: 'Project K.E.Y; workspace-scoped context.'
});

test('normalizes the required planner, executor, critics, synthesizer and arbiter roles', () => {
  const result = normalizeAgentTeamConfig(validTeam());
  assert.equal(result.planner.role, 'planner');
  assert.equal(result.executor.role, 'executor');
  assert.equal(result.critics.length, 2);
  assert.equal(result.synthesizer.role, 'synthesizer');
  assert.equal(result.arbiter.role, 'arbiter');
  assert.equal(result.maxRounds, 2);
});

test('rejects missing roles, missing providers and invalid model bindings', () => {
  const missingArbiter = validTeam();
  delete missingArbiter.arbiter;
  assert.throws(() => normalizeAgentTeamConfig(missingArbiter), { code: 'INVALID_AGENT_TEAM' });

  const invalidProvider = validTeam();
  invalidProvider.executor.providerConnectionId = 'not-a-uuid';
  assert.throws(() => normalizeAgentTeamConfig(invalidProvider), { code: 'INVALID_AGENT_TEAM' });

  const invalidModel = validTeam();
  invalidModel.synthesizer.modelId = '';
  assert.throws(() => normalizeAgentTeamConfig(invalidModel), { code: 'INVALID_AGENT_TEAM' });
});

test('bounds critic count and revision rounds', () => {
  const noCritics = validTeam();
  noCritics.critics = [];
  assert.throws(() => normalizeAgentTeamConfig(noCritics), { code: 'INVALID_AGENT_TEAM' });

  const tooManyCritics = validTeam();
  tooManyCritics.critics = [member('a'), member('b'), member('c'), member('d')];
  assert.throws(() => normalizeAgentTeamConfig(tooManyCritics), { code: 'INVALID_AGENT_TEAM' });

  const tooManyRounds = validTeam();
  tooManyRounds.maxRounds = 3;
  assert.throws(() => normalizeAgentTeamConfig(tooManyRounds), { code: 'INVALID_AGENT_TEAM' });
});

test('bounds role instructions and shared context', () => {
  const longInstructions = validTeam();
  longInstructions.planner.instructions = 'x'.repeat(4001);
  assert.throws(() => normalizeAgentTeamConfig(longInstructions), { code: 'INVALID_AGENT_TEAM' });

  const longContext = validTeam();
  longContext.sharedContext = 'x'.repeat(16001);
  assert.throws(() => normalizeAgentTeamConfig(longContext), { code: 'INVALID_AGENT_TEAM' });
});

test('normalization discards unknown fields so credentials cannot enter persisted team config', () => {
  const payload = validTeam();
  payload.planner.apiKey = 'must-not-be-persisted';
  payload.executor.secret = 'must-not-be-persisted';
  const result = normalizeAgentTeamConfig(payload);
  assert.equal(Object.hasOwn(result.planner, 'apiKey'), false);
  assert.equal(Object.hasOwn(result.executor, 'secret'), false);
  assert.equal(JSON.stringify(result).includes('must-not-be-persisted'), false);
});

test('rejects credential-like values in role instructions and shared context', () => {
  const roleSecret = validTeam();
  roleSecret.planner.instructions = 'Use this token sk-abcdefghijklmnopqrstuvwxyz1234567890';
  assert.throws(() => normalizeAgentTeamConfig(roleSecret), { code: 'INVALID_AGENT_TEAM' });

  const contextSecret = validTeam();
  contextSecret.sharedContext = 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789';
  assert.throws(() => normalizeAgentTeamConfig(contextSecret), { code: 'INVALID_AGENT_TEAM' });
});

test('run task normalization persists only the allowlisted agent-team payload', async () => {
  const [task] = normalizeTasks([{
    key: 'team',
    title: 'Prepare a verified report',
    instructions: 'Use the attached project context and cite uncertainties.',
    input: {
      taskType: 'agent_team',
      agentTeam: validTeam(),
      apiKey: 'must-not-be-persisted',
      secret: 'must-not-be-persisted'
    }
  }]);
  assert.deepEqual(Object.keys(task.input).sort(), ['agentTeam', 'taskType']);
  assert.equal(task.providerConnectionId, providerId);
  assert.equal(task.modelId, 'model-planner');
  assert.equal(JSON.stringify(task.input).includes('must-not-be-persisted'), false);
});

test('agent-team task instructions stay within the shared prompt budget', () => {
  assert.throws(() => normalizeTasks([{
    key: 'team',
    title: 'Large team objective',
    instructions: 'x'.repeat(8001),
    input: { taskType: 'agent_team', agentTeam: validTeam() }
  }]), { code: 'INVALID_AGENT_TEAM' });
});
