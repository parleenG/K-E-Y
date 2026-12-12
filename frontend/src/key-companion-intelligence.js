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


export function usagePeriodBounds(period, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === 'week') {
    const day = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - day);
  } else if (period === 'month') {
    start.setDate(1);
  } else if (period !== 'day') {
    throw new Error('Choose day, week or month for a usage report.');
  }
  const end = new Date(start);
  if (period === 'week') end.setDate(end.getDate() + 7);
  else if (period === 'month') end.setMonth(end.getMonth() + 1);
  else end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString(), label: period };
}

export async function runTokenUsageReport({ period = 'week', fetchImpl = fetch, onStage = () => {}, now = new Date() } = {}) {
  const bounds = usagePeriodBounds(period, now);
  onStage('Checking workspace access');
  const identity = await readJson(fetchImpl, '/api/v1/auth/me');
  const workspace = identity.workspaces?.[0];
  if (!workspace?.id || !UUID.test(workspace.id)) throw new Error('No signed-in workspace is available for this account.');
  const query = new URLSearchParams({ workspaceId: workspace.id, from: bounds.from, to: bounds.to, limit: '100' });
  let path = '/api/v1/usage-events?' + query.toString();
  let page = 0;
  const events = [];
  let summary = null;
  onStage('Collecting usage events');
  while (path && page < 100) {
    const data = await readJson(fetchImpl, path);
    summary = data.summary || summary;
    events.push(...(Array.isArray(data.events) ? data.events : []));
    page += 1;
    const cursor = data.page?.nextCursor;
    path = data.page?.hasMore && cursor
      ? '/api/v1/usage-events?' + query.toString() + '&before=' + encodeURIComponent(cursor)
      : null;
  }
  if (path) throw new Error('Usage history is larger than the safe report page limit. Narrow the reporting period.');
  onStage('Analyzing provider and model usage');
  const totals = { inputTokens: 0, outputTokens: 0, totalTokens: 0, reportedTotalTokens: 0, events: events.length, retriedEvents: 0, failedEvents: 0, unknownOutcomeEvents: 0, pricedEvents: 0, unpricedEvents: 0, knownEstimatedCostUsd: 0 };
  const byProviderModel = new Map();
  const retryByRun = new Map();
  for (const event of events) {
    const input = Number.isFinite(Number(event.inputTokens)) ? Number(event.inputTokens) : 0;
    const output = Number.isFinite(Number(event.outputTokens)) ? Number(event.outputTokens) : 0;
    const total = event.providerTotalTokens != null && Number.isFinite(Number(event.providerTotalTokens))
      ? Number(event.providerTotalTokens) : input + output;
    totals.inputTokens += input;
    totals.outputTokens += output;
    totals.totalTokens += total;
    if (event.providerTotalTokens != null) totals.reportedTotalTokens += Number(event.providerTotalTokens) || 0;
    if (Number(event.attemptNumber) > 1) totals.retriedEvents += 1;
    if (['failed', 'error', 'timeout'].includes(String(event.outcome || '').toLowerCase())) totals.failedEvents += 1;
    if (!event.outcome || event.outcome === 'unknown') totals.unknownOutcomeEvents += 1;
    if (event.pricingStatus === 'priced' && event.estimatedCost != null && Number.isFinite(Number(event.estimatedCost))) {
      totals.pricedEvents += 1;
      totals.knownEstimatedCostUsd += Number(event.estimatedCost);
    } else totals.unpricedEvents += 1;
    const key = [event.provider || 'unknown provider', event.modelId || 'unknown model'].join(' / ');
    const item = byProviderModel.get(key) || { provider: event.provider || 'unknown', modelId: event.modelId || 'unknown', events: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, failedEvents: 0, retriedEvents: 0 };
    item.events += 1; item.inputTokens += input; item.outputTokens += output; item.totalTokens += total;
    if (['failed', 'error', 'timeout'].includes(String(event.outcome || '').toLowerCase())) item.failedEvents += 1;
    if (Number(event.attemptNumber) > 1) item.retriedEvents += 1;
    byProviderModel.set(key, item);
    if (event.runId) retryByRun.set(event.runId, (retryByRun.get(event.runId) || 0) + (Number(event.attemptNumber) > 1 ? 1 : 0));
  }
  const retryTokens = events.filter((event) => Number(event.attemptNumber) > 1)
    .reduce((sum, event) => sum + (Number(event.inputTokens) || 0) + (Number(event.outputTokens) || 0), 0);
  const providerModels = [...byProviderModel.values()].sort((a, b) => b.totalTokens - a.totalTokens);
  const findings = [];
  if (totals.retriedEvents) findings.push({ type: 'retry', title: 'Retry activity detected', detail: totals.retriedEvents + ' events were recorded as retry attempts, accounting for ' + retryTokens.toLocaleString() + ' input/output tokens. Inspect failure causes before treating these tokens as avoidable.' });
  if (totals.failedEvents) findings.push({ type: 'failure', title: 'Failed provider calls', detail: totals.failedEvents + ' failed events were recorded. Resolve recurring errors and provider throttling to reduce repeat work.' });
  if (totals.unpricedEvents) findings.push({ type: 'coverage', title: 'Some usage has no authoritative price', detail: totals.unpricedEvents + ' events are unpriced. The cost subtotal below is not a complete bill.' });
  if (!events.length) findings.push({ type: 'info', title: 'No usage events in this period', detail: 'No ledger events were returned for this date range.' });
  if (summary?.missingEvents) findings.push({ type: 'coverage', title: 'Usage telemetry is incomplete', detail: summary.missingEvents + ' events are marked as missing usage data. Token totals may understate actual consumption.' });
  return {
    generatedAt: new Date().toISOString(), period: bounds, workspace: { id: workspace.id, name: workspace.name || 'Workspace' },
    totals: { ...totals, knownEstimatedCostUsd: Number(totals.knownEstimatedCostUsd.toFixed(8)) },
    ledgerSummary: summary || {}, providerModels, findings,
    caveats: [
      'Token totals use provider-reported totals when present; otherwise input plus output tokens are summed.',
      'Retry attempts are identified from attempt numbers. They are not automatically classified as waste.',
      'Unpriced events are excluded from the known estimated cost subtotal.',
      'The report cannot infer unused provider quota unless the provider supplies authoritative quota data.',
      'Savings opportunities require task-level evidence; this report does not invent a savings percentage.'
    ],
    pagesRead: page
  };
}

export function tokenUsageReportToCsv(report) {
  const rows = [['section', 'provider', 'model', 'events', 'input_tokens', 'output_tokens', 'total_tokens', 'failed_events', 'retried_events']];
  for (const item of report.providerModels) rows.push(['provider_model', item.provider, item.modelId, item.events, item.inputTokens, item.outputTokens, item.totalTokens, item.failedEvents, item.retriedEvents]);
  rows.push(['total', '', '', report.totals.events, report.totals.inputTokens, report.totals.outputTokens, report.totals.totalTokens, report.totals.failedEvents, report.totals.retriedEvents]);
  return rows.map((row) => row.map((value) => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\\r\\n');
}

export async function runWorkspaceIndexScan({ fetchImpl = fetch, onStage = () => {} } = {}) {
  onStage('Checking workspace access');
  const identity = await readJson(fetchImpl, '/api/v1/auth/me');
  const workspace = identity.workspaces?.[0];
  if (!workspace?.id || !UUID.test(workspace.id)) {
    throw new Error('No signed-in workspace is available for indexing.');
  }
  onStage('Crawling workspace metadata');
  const response = await fetchImpl('/api/v1/max/index/scan', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId: workspace.id })
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled below */ }
  if (!response.ok || !body.index) {
    const error = new Error(response.status === 401
      ? 'Sign in to K.E.Y. before indexing your workspace.'
      : body?.error?.message || 'The workspace index could not be updated.');
    error.code = body?.error?.code || 'MAX_INDEX_UNAVAILABLE';
    throw error;
  }
  onStage('Comparing changes');
  return body.index;
}

export function searchWorkspaceIndex(index, query) {
  const term = String(query || '').trim().toLowerCase();
  if (!index?.snapshot || !term) return [];
  const labels = {
    projects: (item) => item.name || 'Project',
    agents: (item) => item.name || item.role || 'Agent',
    runs: (item) => item.status || 'Workflow',
    tasks: (item) => item.taskKey || item.status || 'Task',
    builds: (item) => item.status || 'Build',
    chatSessions: () => 'Chat session',
    events: (item) => item.eventType || 'Activity',
    providers: (item) => item.provider || 'Provider'
  };
  const results = [];
  for (const source of ['projects','agents','runs','tasks','builds','chatSessions','events','providers']) {
    for (const item of index.snapshot[source] || []) {
      const haystack = JSON.stringify(item).toLowerCase();
      if (haystack.includes(term)) results.push({ type: source, id: String(item.id), label: labels[source](item), status: item.status || '', updatedAt: item.updatedAt || item.createdAt || item.completedAt || null });
      if (results.length >= 40) return results;
    }
  }
  return results;
}


export async function runWatchtowerReview({ fetchImpl = fetch, onStage = () => {}, now = new Date() } = {}) {
  onStage('Checking workspace access');
  const identity = await readJson(fetchImpl, '/api/v1/auth/me');
  const workspace = identity.workspaces?.[0];
  if (!workspace?.id || !UUID.test(workspace.id)) throw new Error('No signed-in workspace is available for Watchtower.');

  onStage('Refreshing workspace signals');
  const indexResponse = await fetchImpl('/api/v1/max/index/scan', {
    method: 'POST', credentials: 'include', cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId: workspace.id })
  });
  let indexBody = {};
  try { indexBody = await indexResponse.json(); } catch { /* handled below */ }
  if (!indexResponse.ok || !indexBody.index?.snapshot) {
    throw new Error(indexBody?.error?.message || 'Workspace metadata is unavailable for Watchtower.');
  }

  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const query = new URLSearchParams({ workspaceId: workspace.id, from, limit: '100' });
  onStage('Reviewing provider response signals');
  const usage = await readJson(fetchImpl, '/api/v1/usage-events?' + query.toString());
  const snapshot = indexBody.index.snapshot;
  const events = Array.isArray(usage.events) ? usage.events : [];
  const providers = (snapshot.providers || []).map((item) => {
    const providerEvents = events.filter((event) => event.provider === item.provider);
    const rateLimits = providerEvents.filter((event) => Number(event.httpStatus) === 429 ||
      /RATE_LIMIT|TOO_MANY_REQUESTS|QUOTA_EXCEEDED/i.test(String(event.errorCode || '')));
    return {
      id: item.id, provider: item.provider, status: item.status,
      observedEvents: providerEvents.length, observedRateLimits: rateLimits.length,
      lastRateLimitAt: rateLimits.reduce((latest, event) => {
        const time = event.startedAt || event.completedAt;
        return time && (!latest || Date.parse(time) > Date.parse(latest)) ? time : latest;
      }, null),
      quotaVisibility: 'unavailable'
    };
  });

  const tasksByAgent = new Map();
  for (const task of snapshot.tasks || []) {
    if (!task.assignedAgentId) continue;
    const previous = tasksByAgent.get(task.assignedAgentId);
    if (!previous || Date.parse(task.updatedAt || 0) > Date.parse(previous.lastTaskAt || 0)) {
      tasksByAgent.set(task.assignedAgentId, { lastTaskAt: task.updatedAt || null, taskCount: (previous?.taskCount || 0) + 1 });
    } else previous.taskCount += 1;
  }
  const cutoff = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const agents = (snapshot.agents || []).map((agent) => {
    const activity = tasksByAgent.get(agent.id);
    const lastTaskAt = activity?.lastTaskAt || null;
    const recent = lastTaskAt && Number.isFinite(Date.parse(lastTaskAt)) && Date.parse(lastTaskAt) >= cutoff;
    return { id: agent.id, name: agent.name || agent.role || 'Agent', status: agent.status,
      lastTaskAt, assignedTasksInIndex: activity?.taskCount || 0,
      activitySignal: recent ? 'recent' : 'no_recent_activity' };
  });
  const failedWorkflows = (snapshot.runs || []).filter((run) => {
    const timestamp = run.updatedAt || run.completedAt || run.createdAt;
    return ['failed', 'error'].includes(String(run.status || '').toLowerCase()) &&
      timestamp && Number.isFinite(Date.parse(timestamp)) && Date.parse(timestamp) >= cutoff;
  }).map((run) => ({ id: run.id, status: run.status, updatedAt: run.updatedAt || run.completedAt || run.createdAt || null }));
  const findings = [];
  for (const provider of providers.filter((item) => item.observedRateLimits > 0)) {
    findings.push({ severity: 'warning', type: 'provider_rate_limit',
      title: provider.provider + ' returned rate-limit responses',
      detail: provider.observedRateLimits + ' rate-limit signal(s) were recorded in the last seven days. Review provider limits and retry timing.',
      evidence: provider.lastRateLimitAt || 'HTTP 429 or a rate-limit error code in the usage ledger.' });
  }
  if (failedWorkflows.length) findings.push({ severity: 'warning', type: 'failed_workflows',
    title: 'Failed workflows need review', detail: failedWorkflows.length + ' failed workflow(s) appear in the indexed workspace history.',
    evidence: failedWorkflows.slice(0, 5).map((run) => run.id).join(', ') });
  const inactive = agents.filter((agent) => agent.activitySignal === 'no_recent_activity');
  if (inactive.length) findings.push({ severity: 'info', type: 'agent_activity',
    title: 'No recent assigned-task activity',
    detail: inactive.length + ' agent(s) have no assigned task updated in the seven-day window or no assigned task in the indexed sample. This is an activity signal, not proof an agent is unhealthy.',
    evidence: inactive.slice(0, 8).map((agent) => agent.name).join(', ') });
  if (!findings.length) findings.push({ severity: 'info', type: 'clear',
    title: 'No actionable signals found in the available data',
    detail: 'The indexed workspace and recent usage ledger did not contain failed workflows or observed rate-limit responses.' });

  return {
    generatedAt: new Date(now).toISOString(),
    period: { from, to: new Date(now).toISOString(), days: 7 },
    workspace: { id: workspace.id, name: workspace.name || 'Workspace' },
    sources: { workspaceIndexAt: indexBody.index.lastIndexedAt || null,
      usageEventsReturned: events.length, usageEventsTotal: usage.summary?.totalEvents ?? null },
    providers, agents, failedWorkflows, findings,
    quota: { status: 'unavailable', detail: 'No authoritative remaining-quota or reset data was exposed by the connected provider integrations. K.E.Y. does not infer provider quota from token usage.' },
    caveats: [
      'Provider quota and reset information is unavailable unless a provider explicitly supplies authoritative values; token consumption is not remaining quota.',
      'Rate-limit findings are based only on recorded HTTP 429 responses or explicit rate-limit error codes.',
      'Agent activity uses assigned-task timestamps in the bounded workspace index; no recent activity does not mean an agent is broken.',
      'Workflow failures reflect the current indexed run statuses, not a complete lifetime audit.'
    ]
  };
}


export async function runWorkspaceAnalysis({ fetchImpl = fetch, onStage = () => {}, now = new Date() } = {}) {
  onStage('Refreshing workspace index');
  const index = await runWorkspaceIndexScan({ fetchImpl, onStage: (stage) => onStage(stage) });
  if (!index.snapshot) throw new Error('The workspace index returned no usable snapshot.');
  onStage('Reviewing usage and project activity');
  const usage = await runTokenUsageReport({ period: 'month', fetchImpl, now, onStage });
  const snapshot = index.snapshot;
  const cutoff = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const withinWindow = (item) => {
    const value = item.updatedAt || item.completedAt || item.createdAt;
    return value && Number.isFinite(Date.parse(value)) && Date.parse(value) >= cutoff;
  };
  const runs = (snapshot.runs || []).filter(withinWindow);
  const tasks = (snapshot.tasks || []).filter(withinWindow);
  const builds = snapshot.builds || [];
  const failedRuns = runs.filter((run) => ['failed', 'error'].includes(String(run.status || '').toLowerCase()));
  const retryTasks = tasks.filter((task) => Number(task.attemptCount) > 1);
  const stalledTasks = tasks.filter((task) => ['queued', 'pending', 'running', 'in_progress'].includes(String(task.status || '').toLowerCase()) &&
    Date.parse(task.updatedAt || 0) < now.getTime() - 24 * 60 * 60 * 1000);
  const failedBuilds = builds.filter((build) => ['failed', 'error'].includes(String(build.status || '').toLowerCase()));
  const activeBuilds = builds.filter((build) => ['queued', 'pending', 'building', 'running', 'in_progress'].includes(String(build.status || '').toLowerCase()));
  const projects = (snapshot.projects || []).map((project) => {
    const projectRuns = runs.filter((run) => run.projectId === project.id);
    const projectBuilds = builds.filter((build) => build.projectId === project.id);
    return { id: project.id, name: project.name || 'Untitled project',
      recentRuns: projectRuns.length,
      failedRuns: projectRuns.filter((run) => ['failed', 'error'].includes(String(run.status || '').toLowerCase())).length,
      builds: projectBuilds.length,
      failedBuilds: projectBuilds.filter((build) => ['failed', 'error'].includes(String(build.status || '').toLowerCase())).length };
  });
  const findings = [];
  if (failedRuns.length) findings.push({ severity: 'warning', type: 'workflow_failures',
    title: 'Recent workflow failures',
    detail: failedRuns.length + ' failed workflow(s) were updated in the last 30 days.',
    evidence: failedRuns.slice(0, 8).map((run) => ({ id: run.id, status: run.status, updatedAt: run.updatedAt || run.completedAt || run.createdAt })) });
  if (failedBuilds.length) findings.push({ severity: 'warning', type: 'build_failures',
    title: 'Build failures recorded',
    detail: failedBuilds.length + ' build artifact(s) currently have a failed status.',
    evidence: failedBuilds.slice(0, 8).map((build) => ({ id: build.id, status: build.status, updatedAt: build.updatedAt || build.createdAt })) });
  if (retryTasks.length) findings.push({ severity: 'info', type: 'task_retries',
    title: 'Tasks with multiple attempts',
    detail: retryTasks.length + ' task(s) in the recent indexed sample have an attempt count above one. This indicates retries, not necessarily wasted work.',
    evidence: retryTasks.slice(0, 8).map((task) => ({ id: task.id, attemptCount: task.attemptCount, status: task.status })) });
  if (stalledTasks.length) findings.push({ severity: 'warning', type: 'stale_tasks',
    title: 'Tasks with no recent status update',
    detail: stalledTasks.length + ' pending or active task(s) have not been updated for at least 24 hours.',
    evidence: stalledTasks.slice(0, 8).map((task) => ({ id: task.id, status: task.status, updatedAt: task.updatedAt })) });
  if (usage.totals.failedEvents) findings.push({ severity: 'warning', type: 'provider_failures',
    title: 'Provider request failures',
    detail: usage.totals.failedEvents + ' failed provider event(s) were recorded this calendar month.',
    evidence: usage.findings.filter((item) => item.type === 'failure') });
  if (usage.totals.unpricedEvents) findings.push({ severity: 'info', type: 'pricing_coverage',
    title: 'Incomplete cost coverage',
    detail: usage.totals.unpricedEvents + ' usage event(s) have no authoritative price; the known cost subtotal is not a complete bill.',
    evidence: { pricedEvents: usage.totals.pricedEvents, unpricedEvents: usage.totals.unpricedEvents } });
  if (!findings.length) findings.push({ severity: 'info', type: 'no_findings',
    title: 'No actionable issues found in the available sample',
    detail: 'The current indexed metadata and usage ledger did not expose the failure, retry, stale-task or pricing-coverage signals checked by this review.' });
  const incomplete = index.completeWithinWindow === false;
  if (incomplete) findings.push({ severity: 'info', type: 'index_window',
    title: 'Workspace sample reached its record limit',
    detail: 'At least one indexed source reached its 500-record cap. Findings may not cover the full workspace history.',
    evidence: index.counts || {} });
  return {
    generatedAt: now.toISOString(),
    period: { from: new Date(cutoff).toISOString(), to: now.toISOString(), days: 30 },
    workspace: usage.workspace,
    index: { indexedItems: index.indexedItems, lastIndexedAt: index.lastIndexedAt || null,
      completeWithinWindow: !incomplete, counts: index.counts || {}, changes: index.changeTotals || { added: 0, updated: 0, removed: 0 } },
    summary: { projects: projects.length, workflows: runs.length, failedWorkflows: failedRuns.length,
      tasks: tasks.length, retriedTasks: retryTasks.length, staleTasks: stalledTasks.length,
      builds: builds.length, failedBuilds: failedBuilds.length, activeBuilds: activeBuilds.length,
      agents: (snapshot.agents || []).length, providers: (snapshot.providers || []).length,
      usageEvents: usage.totals.events, totalTokens: usage.totals.totalTokens,
      failedProviderEvents: usage.totals.failedEvents, pricedEvents: usage.totals.pricedEvents,
      unpricedEvents: usage.totals.unpricedEvents, knownEstimatedCostUsd: usage.totals.knownEstimatedCostUsd },
    projects, findings,
    usage: { period: usage.period, totals: usage.totals, providerModels: usage.providerModels.slice(0, 10) },
    limitations: [
      'Workspace metadata is bounded to the latest 500 records per source; findings are not a complete lifetime audit.',
      'Workflow and task findings use the last 30 days of indexed timestamps. Build failure status reflects the current indexed status.',
      'Usage totals cover the current calendar month, while workflow and task activity use a rolling 30-day window.',
      'The review identifies correlations and operational signals; it does not claim root causes or automatically change workflows.',
      'Provider quota and reset values are not inferred from token usage.'
    ]
  };
}

export function workspaceAnalysisToCsv(report) {
  const rows = [['section','name','status','count','detail']];
  rows.push(['summary','projects','',report.summary.projects,'']);
  rows.push(['summary','workflows','',report.summary.workflows,'']);
  rows.push(['summary','failed workflows','',report.summary.failedWorkflows,'']);
  rows.push(['summary','stale tasks','',report.summary.staleTasks,'']);
  rows.push(['summary','failed builds','',report.summary.failedBuilds,'']);
  rows.push(['summary','total tokens','',report.summary.totalTokens,'']);
  rows.push(['summary','known estimated cost USD','',report.summary.knownEstimatedCostUsd,'']);
  for (const project of report.projects) rows.push(['project',project.name,'',project.recentRuns,project.failedRuns+' failed runs; '+project.builds+' builds; '+project.failedBuilds+' failed builds']);
  for (const finding of report.findings) rows.push(['finding',finding.title,finding.severity,'',finding.detail]);
  return rows.map((row)=>row.map((value)=>'"'+String(value ?? '').replace(/"/g,'""')+'"').join(',')).join('\\r\\n');
}
