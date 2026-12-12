function timestamp(item) {
  return item?.updatedAt || item?.completedAt || item?.createdAt || item?.startedAt || null;
}

function recent(item, cutoff) {
  const value = timestamp(item);
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && parsed >= cutoff;
}

export function buildMaxMonitoringFindings({ snapshot = {}, providerUsage = [], indexMetadata = null, now = new Date() } = {}) {
  const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const oneDayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  const runs = Array.isArray(snapshot.runs) ? snapshot.runs : [];
  const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
  const builds = Array.isArray(snapshot.builds) ? snapshot.builds : [];
  const failedRuns = runs.filter((run) => ['failed','error'].includes(String(run.status || '').toLowerCase()) && recent(run, sevenDaysAgo));
  const staleTasks = tasks.filter((task) => {
    const status = String(task.status || '').toLowerCase();
    const parsed = Date.parse(task.updatedAt || 0);
    return ['pending','ready','running','waiting_approval','verifying'].includes(status) && Number.isFinite(parsed) && parsed < oneDayAgo;
  });
  const failedBuilds = builds.filter((build) => ['failed','error'].includes(String(build.status || '').toLowerCase()));
  const failedProviderCalls = providerUsage.filter((event) => event.outcome === 'failed');
  const rateLimitedCalls = providerUsage.filter((event) => Number(event.http_status) === 429 || event.error_code === 'PROVIDER_RATE_LIMITED');
  const findings = [];

  if (failedRuns.length) findings.push({
    id: 'recent-workflow-failures', type: 'workflow_failures', severity: 'warning',
    title: 'Recent workflow failures',
    detail: failedRuns.length + ' workflow(s) have a recorded failed status in the last seven days.',
    evidenceIds: failedRuns.slice(0, 10).map((run) => run.id)
  });
  if (staleTasks.length) findings.push({
    id: 'stale-active-tasks', type: 'stale_tasks', severity: 'warning',
    title: 'Tasks without a recent status update',
    detail: staleTasks.length + ' pending or active task(s) have not changed for at least 24 hours.',
    evidenceIds: staleTasks.slice(0, 10).map((task) => task.id)
  });
  if (failedBuilds.length) findings.push({
    id: 'failed-builds', type: 'build_failures', severity: 'warning',
    title: 'Build failures recorded',
    detail: failedBuilds.length + ' build artifact(s) currently have a failed status.',
    evidenceIds: failedBuilds.slice(0, 10).map((build) => build.id)
  });
  if (failedProviderCalls.length) findings.push({
    id: 'provider-call-failures', type: 'provider_failures', severity: 'warning',
    title: 'Provider request failures',
    detail: failedProviderCalls.length + ' failed provider request(s) were recorded in the seven-day monitoring window.',
    evidenceIds: failedProviderCalls.slice(0, 10).map((event) => event.id)
  });
  if (rateLimitedCalls.length) findings.push({
    id: 'provider-rate-limits', type: 'provider_rate_limits', severity: 'info',
    title: 'Provider rate-limit responses',
    detail: rateLimitedCalls.length + ' provider request(s) returned an HTTP 429 or the recorded provider rate-limit code.',
    evidenceIds: rateLimitedCalls.slice(0, 10).map((event) => event.id)
  });

  return {
    generatedAt: now.toISOString(),
    window: { from: new Date(sevenDaysAgo).toISOString(), to: now.toISOString(), days: 7 },
    indexedItems: Number(snapshot.indexedItems || 0),
    index: indexMetadata ? {
      lastIndexedAt: indexMetadata.lastIndexedAt || null,
      sourceWatermarks: indexMetadata.sourceWatermarks || {},
      counts: indexMetadata.counts || {},
      completeWithinWindow: indexMetadata.completeWithinWindow === true,
      atLimitSources: Object.entries(indexMetadata.counts || {}).filter(([, count]) => Number(count) >= 500).map(([source]) => source)
    } : null,
    findings,
    summary: {
      failedWorkflows: failedRuns.length,
      staleTasks: staleTasks.length,
      failedBuilds: failedBuilds.length,
      failedProviderCalls: failedProviderCalls.length,
      rateLimitedCalls: rateLimitedCalls.length
    },
    limitations: [
      'This is a read-only metadata and usage-signal review, not a root-cause analysis.',
      'The workspace index is bounded to the latest 500 records per source; source counts at the limit may be incomplete.',
      'Provider quotas and reset times are never inferred from token usage.'
    ]
  };
}
