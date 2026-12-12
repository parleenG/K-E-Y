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
    provider: item.provider, displayName: item.displayName || item.provider,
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
