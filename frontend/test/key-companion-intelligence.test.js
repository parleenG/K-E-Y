import test from 'node:test';
import assert from 'node:assert/strict';
import { runWorkspaceIntelligenceScan, intelligenceReportToCsv, loadConnectedProviderModels, generateWorkspaceAiInsights } from '../src/key-companion-intelligence.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const responses = {
  '/api/v1/auth/me': { user: { id: 'user-1' }, workspaces: [{ id: workspaceId, name: 'Demo workspace' }] },
  ['/api/v1/providers?workspaceId=' + workspaceId]: { connections: [{ id: '22222222-2222-4222-8222-222222222222', provider: 'openai', displayName: 'OpenAI', status: 'connected', apiKey: 'must-not-leak' }] },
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


test('MAX loads only supported model IDs from a signed-in connected provider', async () => {
  const calls = [];
  const models = await loadConnectedProviderModels({
    workspaceId,
    providerConnectionId: '22222222-2222-4222-8222-222222222222',
    fetchImpl: async (path, options) => {
      calls.push({ path, options });
      return { ok: true, status: 200, async json() {
        return { models: [{ id: 'gpt-4.1-mini', name: 'GPT 4.1 mini' }, { id: 'bad/model', name: 'Unsupported path model' }] };
      } };
    }
  });
  assert.deepEqual(models, [{ id: 'gpt-4.1-mini', name: 'GPT 4.1 mini' }]);
  assert.equal(calls[0].options.credentials, 'include');
  assert.ok(calls[0].path.includes('/api/v1/providers/22222222-2222-4222-8222-222222222222/models'));
});

test('MAX AI analysis sends only compact redacted aggregates through the selected provider', async () => {
  let request;
  const report = {
    workspace: { id: workspaceId, name: 'Private workspace name' },
    summary: { providers: 1, connectedProviders: 1, agents: 2, workflows: 3, builds: 1, workflowStatuses: { completed: 2, failed: 1 }, agentStatuses: { idle: 2 } },
    providers: [{ id: '22222222-2222-4222-8222-222222222222', provider: 'openai', displayName: 'OpenAI', status: 'connected' }],
    agents: [{ name: 'Secret named agent', role: 'planner', capabilities: ['planning'], status: 'idle', configuration: { systemPrompt: 'private system prompt' } }],
    workflows: [{ objective: 'private workflow objective', status: 'failed' }],
    builds: [{ title: 'private build title', status: 'active' }],
    usage: { totalEvents: 4, reportedEvents: 3, partialEvents: 1, missingEvents: 0, unresolvedEvents: 0, pricedEvents: 2, unpricedEvents: 2, knownEstimatedCostUsd: 0.02, pricingCurrency: 'USD' },
    coverage: { usage: 'available' }
  };
  const result = await generateWorkspaceAiInsights({
    report,
    providerConnectionId: '22222222-2222-4222-8222-222222222222',
    modelId: 'gpt-4.1-mini',
    fetchImpl: async (path, options) => {
      request = { path, options, payload: JSON.parse(options.body) };
      return { ok: true, status: 200, async json() {
        return { text: JSON.stringify({
          executiveSummary: 'The workflow history includes one failed run.',
          findings: [{ type: 'risk', title: 'Workflow failure present', detail: 'One of three recent runs is marked failed.', evidence: '2 completed and 1 failed.' }],
          recommendations: [{ priority: 'medium', title: 'Review failed run', action: 'Inspect its task-level error before retrying.', reason: 'A failure is recorded in the available run summary.' }],
          caveats: ['The scan does not include task-level error details.']
        }), inputTokens: 500, outputTokens: 120, tokensReported: true, latencyMs: 800 };
      } };
    }
  });
  assert.ok(request.path.endsWith('/22222222-2222-4222-8222-222222222222/chat'));
  assert.equal(request.payload.workspaceId, workspaceId);
  assert.equal(request.payload.modelId, 'gpt-4.1-mini');
  assert.equal(request.payload.jsonMode, true);
  assert.equal(request.options.credentials, 'include');
  const sent = request.payload.userPrompt;
  assert.equal(sent.includes('private system prompt'), false);
  assert.equal(sent.includes('private workflow objective'), false);
  assert.equal(sent.includes('private build title'), false);
  assert.equal(sent.includes('Secret named agent'), false);
  assert.equal(sent.includes('Private workspace name'), false);
  assert.equal(result.findings.length, 1);
  assert.equal(result.recommendations[0].priority, 'medium');
  assert.equal(result.usage.inputTokens, 500);
});

test('MAX rejects malformed AI output instead of presenting fabricated findings', async () => {
  await assert.rejects(
    generateWorkspaceAiInsights({
      report: { workspace: { id: workspaceId }, summary: {}, providers: [], agents: [], workflows: [], builds: [], usage: {}, coverage: {} },
      providerConnectionId: '22222222-2222-4222-8222-222222222222',
      modelId: 'gpt-4.1-mini',
      fetchImpl: async () => ({ ok: true, status: 200, async json() { return { text: 'not json' }; } })
    }),
    /unreadable analysis/
  );
});
