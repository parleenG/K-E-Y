import { setTimeout as delay } from 'node:timers/promises';

const apiBase = String(process.env.KEY_BENCHMARK_API_URL || '').replace(/\/$/, '');
const token = process.env.KEY_BENCHMARK_BEARER_TOKEN;
const workspaceId = process.env.KEY_BENCHMARK_WORKSPACE_ID;
const targets = process.env.KEY_BENCHMARK_TARGETS_JSON ? JSON.parse(process.env.KEY_BENCHMARK_TARGETS_JSON) : {};
const timeoutMs = Math.max(60_000, Math.min(30 * 60_000, Number(process.env.KEY_BENCHMARK_RUN_TIMEOUT_MS) || 20 * 60_000));

function requireConfig(provider) {
  if (!apiBase || !token || !workspaceId) throw new Error('K.E.Y benchmark API configuration is incomplete');
  const target = targets[provider];
  if (!target?.providerConnectionId || !target?.modelId) throw new Error('No K.E.Y benchmark target configured for ' + provider);
  return target;
}

async function request(path, options = {}) {
  const response = await fetch(apiBase + path, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer ' + token,
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error('K.E.Y API request failed with HTTP ' + response.status);
  return response.json();
}

function resultText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return String(value);
  for (const key of ['output', 'text', 'content', 'answer', 'summary']) {
    if (typeof value[key] === 'string') return value[key];
  }
  return JSON.stringify(value);
}

export async function runTask({ task, provider, contextMode }) {
  const target = requireConfig(provider);
  const steps = task.steps.map((step, index) => ({
    ...step,
    dependsOn: contextMode === 'broadcast' ? task.steps.slice(0, index).map((previous) => previous.key) : step.dependsOn
  }));
  const keyMap = new Map(steps.map((step) => [step.key, 'bench_' + step.key]));
  const fallbackRoutes = Object.entries(targets)
    .filter(([name, route]) => name !== provider && route?.providerConnectionId && route?.modelId)
    .slice(0, 3)
    .map(([providerType, route]) => ({
      providerConnectionId: route.providerConnectionId,
      modelId: route.modelId,
      providerType
    }));
  const requestTasks = steps.map((step) => ({
    key: keyMap.get(step.key),
    title: '[' + task.id + '] ' + step.title,
    instructions: 'Benchmark objective: ' + task.objective + '\n\nStep: ' + step.instructions + '\n\nReturn a concise, evidence-based result. Do not claim tests or research were performed unless the output includes the evidence.\n\nBenchmark task ID: ' + task.id + '; context mode: ' + contextMode + '.',
    assignedAgentId: target.agentId || null,
    providerConnectionId: target.providerConnectionId,
    modelId: target.modelId,
    dependsOn: step.dependsOn.map((dependency) => keyMap.get(dependency)),
    input: {
      benchmark: { taskId: task.id, contextMode, contextTags: step.contextTags || [] },
      fallbackRoutes
    }
  }));
  const startedAt = Date.now();
  const created = await request('/api/v1/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workspaceId,
      objective: 'Benchmark: ' + task.title + ' [' + provider + ' / ' + contextMode + ']',
      concurrency: 3,
      tasks: requestTasks
    })
  });
  const runId = created?.run?.id;
  if (!runId) throw new Error('K.E.Y did not return a run identifier');
  const deadline = startedAt + timeoutMs;
  let snapshot;
  while (Date.now() < deadline) {
    await delay(2000);
    const path = '/api/v1/runs/' + encodeURIComponent(runId) + '?workspaceId=' + encodeURIComponent(workspaceId);
    snapshot = await request(path);
    const status = snapshot?.run?.status;
    if (['completed', 'failed', 'cancelled'].includes(status)) break;
  }
  if (!snapshot?.run || !['completed', 'failed', 'cancelled'].includes(snapshot.run.status)) {
    throw new Error('K.E.Y benchmark run timed out; the run may still be visible in Run History');
  }
  const taskRows = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
  const byKey = new Map(taskRows.map((row) => [row.task_key, row]));
  const outputs = [];
  const providersUsed = [...new Set(taskRows.map((row) => row.result?.provider).filter(Boolean))];
  const fallbackSteps = taskRows.filter((row) => row.result?.fallbackUsed === true).length;
  let inputChars = 0;
  let outputChars = 0;
  let reportedInputTokens = 0;
  let reportedOutputTokens = 0;
  let reportedUsageSteps = 0;
  for (const step of steps) {
    const row = byKey.get(keyMap.get(step.key));
    const result = row?.result;
    const output = resultText(result);
    outputs.push(output);
    outputChars += output.length;
    const dependencyText = step.dependsOn
      .map((dependency) => resultText(byKey.get(keyMap.get(dependency))?.result))
      .join('\n');
    inputChars += task.objective.length + step.instructions.length + dependencyText.length;
    if (Number.isSafeInteger(result?.inputTokens) && Number.isSafeInteger(result?.outputTokens)) {
      reportedInputTokens += result.inputTokens;
      reportedOutputTokens += result.outputTokens;
      reportedUsageSteps += 1;
    }
  }
  const allUsageReported = reportedUsageSteps === steps.length;
  return {
    status: snapshot.run.status === 'completed' && taskRows.every((row) => row.status === 'completed') ? 'completed' : 'failed',
    output: outputs.join('\n'),
    latencyMs: Date.now() - startedAt,
    inputTokens: allUsageReported ? reportedInputTokens : Math.ceil(inputChars / 4),
    outputTokens: allUsageReported ? reportedOutputTokens : Math.ceil(outputChars / 4),
    usageBasis: allUsageReported ? 'provider-reported' : 'estimated',
    providersUsed,
    fallbackSteps,
    simulated: false
  };
}
