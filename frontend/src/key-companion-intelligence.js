const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readJson(fetchImpl, path) {
  const response = await fetchImpl(path, {
    method: 'GET', credentials: 'include', cache: 'no-store',
    headers: { Accept: 'application/json' }
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled below */ }
  if (!response.ok) {
    const error = new Error(response.status === 401
      ? 'Sign in to K.E.Y. before running a workspace scan.'
      : 'A workspace data source is currently unavailable.');
    error.code = body?.error?.code || 'WORKSPACE_SCAN_SOURCE_UNAVAILABLE';
    throw error;
  }
  return body;
}

function countByStatus(items) {
  return items.reduce((counts, item) => {
    const key = String(item.status || 'unknown').toLowerCase();
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

export async function runWorkspaceIntelligenceScan({ fetchImpl = fetch, onStage = () => {} } = {}) {
  onStage('Overview');
  const identity = await readJson(fetchImpl, '/api/v1/auth/me');
  const workspace = identity.workspaces?.[0];
  if (!workspace?.id || !UUID.test(workspace.id)) {
    throw new Error('No signed-in workspace is available for this account.');
  }
  const workspaceId = workspace.id;
  const endpoint = (path) => '/api/v1/' + path + '?workspaceId=' + encodeURIComponent(workspaceId);

  onStage('Providers');
  const providerData = await readJson(fetchImpl, endpoint('providers'));
  const providers = (providerData.connections || []).map((item) => ({
    id: item.id, provider: item.provider, displayName: item.displayName || item.provider,
    status: item.status, createdAt: item.createdAt || null,
    lastValidatedAt: item.lastValidatedAt || null
  }));

  onStage('Agents');
  const agentData = await readJson(fetchImpl, endpoint('workspace/agents'));
  const agents = (agentData.agents || []).map((item) => ({
    id: item.id, name: item.name, role: item.role, modelId: item.modelId || null,
    status: item.status, capabilities: Array.isArray(item.capabilities) ? item.capabilities : []
  }));

  onStage('Workflows');
  const runData = await readJson(fetchImpl, endpoint('runs'));
  const workflows = (runData.runs || []).map((item) => ({
    id: item.id, status: item.status, createdAt: item.createdAt || null,
    updatedAt: item.updatedAt || null, startedAt: item.startedAt || null,
    completedAt: item.completedAt || null, projectId: item.projectId || null
  }));

  onStage('My Builds');
  const buildData = await readJson(fetchImpl, endpoint('builds'));
  const builds = (buildData.builds || []).map((item) => ({
    id: item.id, title: item.title, status: item.status,
    currentVersion: item.currentVersion || null, createdAt: item.createdAt || null,
    updatedAt: item.updatedAt || null, projectId: item.projectId || null
  }));

  onStage('Projects and history');
  const [projectData, sessionData] = await Promise.all([
    readJson(fetchImpl, endpoint('workspace/projects')),
    readJson(fetchImpl, endpoint('chat-sessions'))
  ]);
  const projects = (projectData.projects || []).map((item) => ({
    id: item.id, name: item.name, createdAt: item.createdAt || null, updatedAt: item.updatedAt || null
  }));
  const sessions = (sessionData.sessions || []).map((item) => ({
    id: item.id, projectId: item.projectId || null,
    createdAt: item.createdAt || null, updatedAt: item.updatedAt || null
  }));

  onStage('Token Usage');
  const usageData = await readJson(fetchImpl, endpoint('usage-events'));
  const usage = {
    totalEvents: Number(usageData.summary?.totalEvents || 0),
    reportedEvents: Number(usageData.summary?.reportedEvents || 0),
    partialEvents: Number(usageData.summary?.partialEvents || 0),
    missingEvents: Number(usageData.summary?.missingEvents || 0),
    unresolvedEvents: Number(usageData.summary?.unresolvedEvents || 0),
    pricedEvents: Number(usageData.summary?.pricedEvents || 0),
    unpricedEvents: Number(usageData.summary?.unpricedEvents || 0),
    knownEstimatedCostUsd: usageData.summary?.knownEstimatedCostUsd == null ? null : Number(usageData.summary.knownEstimatedCostUsd),
    pricingCurrency: usageData.summary?.pricingCurrency || 'USD'
  };

  onStage('Preparing report');
  return {
    schemaVersion: 1, generatedAt: new Date().toISOString(),
    source: 'K.E.Y. authenticated workspace APIs',
    workspace: { id: workspace.id, name: workspace.name || 'Workspace' },
    coverage: {
      providers: 'available', agents: 'available', workflows: 'available',
      builds: 'available', projects: 'available', sessions: 'available',
      usage: usage.totalEvents ? 'available' : 'no usage events recorded'
    },
    summary: {
      providers: providers.length, connectedProviders: providers.filter((item) => item.status === 'connected').length,
      agents: agents.length, workflows: workflows.length, builds: builds.length,
      projects: projects.length, sessions: sessions.length,
      workflowStatuses: countByStatus(workflows), agentStatuses: countByStatus(agents)
    },
    providers, agents, workflows, builds, projects, sessions, usage
  };
}

export function intelligenceReportToCsv(report) {
  const rows = [['section', 'name', 'status', 'detail', 'timestamp']];
  for (const item of report.providers || []) rows.push(['provider', item.displayName, item.status, item.provider, item.lastValidatedAt || '']);
  for (const item of report.agents || []) rows.push(['agent', item.name, item.status, [item.role, item.modelId].filter(Boolean).join(' · '), '']);
  for (const item of report.workflows || []) rows.push(['workflow', item.id, item.status, item.projectId || '', item.createdAt || '']);
  for (const item of report.builds || []) rows.push(['build', item.title, item.status, 'version ' + (item.currentVersion ?? 'unknown'), item.updatedAt || '']);
  for (const item of report.projects || []) rows.push(['project', item.name, '', item.id, item.updatedAt || '']);
  rows.push(['usage', 'total events', '', report.usage.totalEvents, '']);
  rows.push(['usage', 'priced events', '', report.usage.pricedEvents, '']);
  rows.push(['usage', 'unpriced events', '', report.usage.unpricedEvents, '']);
  rows.push(['usage', 'known estimated cost USD', '', report.usage.knownEstimatedCostUsd ?? 'not available', '']);
  return rows.map((row) => row.map((value) => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
}


const PROVIDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODEL_ID = /^[a-zA-Z0-9._:-]{1,200}$/;

async function postJson(fetchImpl, path, payload) {
  const response = await fetchImpl(path, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled below */ }
  if (!response.ok) {
    const message = response.status === 401
      ? 'Sign in to K.E.Y. before generating AI insights.'
      : response.status === 429
        ? 'MAX has reached the provider chat request limit. Please wait and try again.'
        : response.status === 404
          ? 'The selected provider connection is no longer available.'
          : 'The selected AI provider could not complete the analysis.';
    const error = new Error(message);
    error.code = body?.error?.code || 'MAX_ANALYSIS_FAILED';
    throw error;
  }
  return body;
}

export async function loadConnectedProviderModels({ fetchImpl = fetch, workspaceId, providerConnectionId } = {}) {
  if (!UUID.test(workspaceId || '') || !PROVIDER_ID.test(providerConnectionId || '')) {
    throw new Error('Choose a valid connected provider before loading its models.');
  }
  const path = '/api/v1/providers/' + encodeURIComponent(providerConnectionId)
    + '/models?workspaceId=' + encodeURIComponent(workspaceId);
  const data = await readJson(fetchImpl, path);
  return (data.models || [])
    .filter((model) => typeof model.id === 'string' && MODEL_ID.test(model.id))
    .map((model) => ({ id: model.id, name: model.name || model.id }))
    .slice(0, 200);
}

function compactAnalysisEvidence(report) {
  const roleCounts = {};
  const capabilityCounts = {};
  for (const agent of report.agents || []) {
    const role = String(agent.role || 'unspecified').slice(0, 64);
    roleCounts[role] = (roleCounts[role] || 0) + 1;
    for (const capability of (agent.capabilities || []).slice(0, 20)) {
      const key = String(capability).slice(0, 64);
      capabilityCounts[key] = (capabilityCounts[key] || 0) + 1;
    }
  }
  const buildStatuses = countByStatus(report.builds || []);
  return {
    summary: report.summary,
    providers: (report.providers || []).map((item) => ({
      provider: item.provider, status: item.status
    })),
    agentRoles: roleCounts,
    agentCapabilities: capabilityCounts,
    workflowStatuses: report.summary?.workflowStatuses || {},
    buildStatuses,
    usage: {
      totalEvents: report.usage?.totalEvents ?? 0,
      reportedEvents: report.usage?.reportedEvents ?? 0,
      partialEvents: report.usage?.partialEvents ?? 0,
      missingEvents: report.usage?.missingEvents ?? 0,
      unresolvedEvents: report.usage?.unresolvedEvents ?? 0,
      pricedEvents: report.usage?.pricedEvents ?? 0,
      unpricedEvents: report.usage?.unpricedEvents ?? 0,
      knownEstimatedCostUsd: report.usage?.knownEstimatedCostUsd ?? null,
      pricingCurrency: report.usage?.pricingCurrency || 'USD'
    },
    dataCoverage: report.coverage
  };
}

function boundedText(value, maxLength = 600) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function validateAnalysis(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch {
    throw new Error('The provider returned an unreadable analysis. Try another model.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The provider returned an invalid analysis format.');
  }
  const findings = Array.isArray(parsed.findings) ? parsed.findings.slice(0, 6).map((item) => ({
    type: ['strength', 'risk', 'observation'].includes(item?.type) ? item.type : 'observation',
    title: boundedText(item?.title, 120),
    detail: boundedText(item?.detail, 500),
    evidence: boundedText(item?.evidence, 300)
  })).filter((item) => item.title && item.detail) : [];
  const recommendations = Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 6).map((item) => ({
    priority: ['high', 'medium', 'low'].includes(item?.priority) ? item.priority : 'medium',
    title: boundedText(item?.title, 120),
    action: boundedText(item?.action, 500),
    reason: boundedText(item?.reason, 300)
  })).filter((item) => item.title && item.action) : [];
  const caveats = Array.isArray(parsed.caveats)
    ? parsed.caveats.slice(0, 5).map((item) => boundedText(item, 300)).filter(Boolean)
    : [];
  const executiveSummary = boundedText(parsed.executiveSummary, 900);
  if (!executiveSummary || (!findings.length && !recommendations.length)) {
    throw new Error('The provider response did not contain enough structured analysis. Try another model.');
  }
  return { executiveSummary, findings, recommendations, caveats };
}

export async function generateWorkspaceAiInsights({
  fetchImpl = fetch, report, providerConnectionId, modelId
} = {}) {
  if (!report?.workspace?.id || !UUID.test(report.workspace.id)) {
    throw new Error('Run a workspace scan before generating AI insights.');
  }
  if (!PROVIDER_ID.test(providerConnectionId || '') || !MODEL_ID.test(modelId || '')) {
    throw new Error('Choose a connected provider and a supported model.');
  }
  const evidence = compactAnalysisEvidence(report);
  const systemPrompt = [
    'You are MAX, the analytical companion inside K.E.Y.',
    'Analyze only the supplied, redacted workspace aggregates and metadata.',
    'Never invent metrics, causes, incidents, savings, dates, or capabilities.',
    'Treat missing, unpriced, partial, and unresolved usage as uncertainty.',
    'Do not infer that a provider is healthy merely because it is connected.',
    'Give practical, prioritized recommendations grounded in the evidence.',
    'If evidence is insufficient, say so in caveats and avoid speculation.',
    'Return only valid JSON with this shape:',
    '{"executiveSummary":"...","findings":[{"type":"strength|risk|observation","title":"...","detail":"...","evidence":"..."}],"recommendations":[{"priority":"high|medium|low","title":"...","action":"...","reason":"..."}],"caveats":["..."]}',
    'Limit findings and recommendations to six each. Keep the language concise.'
  ].join(' ');
  const userPrompt = 'Review this redacted workspace evidence. Do not ask for or assume access to anything outside this data:\n'
    + JSON.stringify(evidence);
  const result = await postJson(fetchImpl,
    '/api/v1/providers/' + encodeURIComponent(providerConnectionId) + '/chat',
    {
      workspaceId: report.workspace.id,
      modelId,
      systemPrompt,
      userPrompt,
      jsonMode: true
    }
  );
  const analysis = validateAnalysis(result.text || '');
  return {
    ...analysis,
    generatedAt: new Date().toISOString(),
    providerConnectionId,
    modelId,
    usage: {
      inputTokens: Number.isFinite(result.inputTokens) ? result.inputTokens : null,
      outputTokens: Number.isFinite(result.outputTokens) ? result.outputTokens : null,
      tokensReported: Boolean(result.tokensReported),
      latencyMs: Number.isFinite(result.latencyMs) ? result.latencyMs : null
    }
  };
}
