import { readFile, mkdir, writeFile, appendFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i];
  if (key.startsWith('--')) args.set(key.slice(2), process.argv[++i] ?? 'true');
}
const option = (name, fallback) => args.get(name) ?? fallback;
const suite = option('suite', 'smoke');
const adapterName = option('adapter', 'fixture');
const contextOption = option('context', 'both');
const maxRuns = Number(option('max-runs', process.env.KEY_BENCHMARK_MAX_RUNS || '240'));
const outputDir = resolve(option('output', 'artifacts/orchestration-benchmark'));
if (!['smoke', 'full'].includes(suite)) throw new Error('suite must be smoke or full');
if (!['fixture', 'key-runs'].includes(adapterName)) throw new Error('adapter must be fixture or key-runs');
if (!['both', 'scoped', 'broadcast'].includes(contextOption)) throw new Error('context must be both, scoped, or broadcast');
if (!Number.isInteger(maxRuns) || maxRuns < 1 || maxRuns > 240) throw new Error('max-runs must be an integer between 1 and 240');

const catalog = JSON.parse(await readFile(resolve(root, 'benchmarks/tasks.json'), 'utf8'));
const allTasks = catalog.tasks;
const tasks = suite === 'smoke' ? allTasks.filter((task) => task.smoke) : allTasks;
const providers = (process.env.KEY_BENCHMARK_PROVIDERS || 'gemini,openai,openrouter,groq').split(',').map((v) => v.trim()).filter(Boolean);
const contexts = contextOption === 'both' ? ['scoped', 'broadcast'] : [contextOption];
const planned = tasks.flatMap((task) => providers.flatMap((provider) => contexts.map((contextMode) => ({ task, provider, contextMode }))));
const selected = planned.slice(0, maxRuns);
const adapterPath = adapterName === 'fixture' ? './adapters/fixture.mjs' : './adapters/key-runs.mjs';
const adapter = await import(pathToFileURL(resolve(root, 'benchmarks', adapterPath)).href);
const pricing = process.env.KEY_BENCHMARK_PRICING_JSON ? JSON.parse(process.env.KEY_BENCHMARK_PRICING_JSON) : {};
const costCap = process.env.KEY_BENCHMARK_MAX_COST_USD ? Number(process.env.KEY_BENCHMARK_MAX_COST_USD) : null;
if (costCap !== null && (!Number.isFinite(costCap) || costCap <= 0)) throw new Error('KEY_BENCHMARK_MAX_COST_USD must be a positive number');
if (costCap !== null && providers.some((provider) => !pricing[provider] || !Number.isFinite(Number(pricing[provider].inputPer1M)) || !Number.isFinite(Number(pricing[provider].outputPer1M)))) throw new Error('A complete per-provider pricing map is required when a maximum cost is configured');

function costFor(provider, inputTokens, outputTokens) {
  const rate = pricing[provider];
  if (!rate || !Number.isFinite(Number(rate.inputPer1M)) || !Number.isFinite(Number(rate.outputPer1M))) return null;
  return inputTokens * Number(rate.inputPer1M) / 1_000_000 + outputTokens * Number(rate.outputPer1M) / 1_000_000;
}
function estimateTokens(value) {
  return Math.ceil(String(value ?? '').length / 4);
}
function evaluate(task, outcome) {
  const text = String(outcome.output ?? '').toLowerCase();
  const signals = task.requiredSignals || [];
  const missing = signals.filter((signal) => !text.includes(signal.toLowerCase()));
  return { passed: outcome.status === 'completed' && text.trim().length > 0 && missing.length === 0, missingSignals: missing };
}
function aggregate(results) {
  const groups = new Map();
  for (const result of results) {
    const key = result.provider + ':' + result.contextMode;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result);
  }
  return [...groups.entries()].map(([key, items]) => {
    const [provider, contextMode] = key.split(':');
    const sum = (field) => items.reduce((total, item) => total + (Number(item[field]) || 0), 0);
    const knownCosts = items.filter((item) => Number.isFinite(item.costUsd));
    return {
      provider, contextMode, runs: items.length,
      passed: items.filter((item) => item.passed).length,
      passRate: items.length ? items.filter((item) => item.passed).length / items.length : 0,
      avgLatencyMs: items.length ? Math.round(sum('latencyMs') / items.length) : 0,
      inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'),
      costUsd: knownCosts.length === items.length ? Number(knownCosts.reduce((total, item) => total + item.costUsd, 0).toFixed(6)) : null,\n      avgCostPerTaskUsd: knownCosts.length === items.length && items.length ? Number((knownCosts.reduce((total, item) => total + item.costUsd, 0) / items.length).toFixed(6)) : null
    };
  });
}
function markdown(scorecard, groups) {
  const lines = [
    '# K.E.Y Orchestration Benchmark',
    '',
    `- Suite: **${scorecard.suite}** · Dataset: **${scorecard.datasetVersion}** · Adapter: **${scorecard.adapter}**`,
    `- Execution: **${scorecard.simulated ? 'SIMULATED / FIXTURE' : 'LIVE K.E.Y RUNS'}** · Generated: ${scorecard.generatedAt}`,
    `- Completed: ${scorecard.completedRuns}/${scorecard.plannedRuns} · Context modes: ${scorecard.contextModes.join(', ')}`,
    '',
    '> Pass rate is a heuristic signal-match score, not proof of semantic correctness. Review task outputs before using scores for model selection.',
    '',
    '## Provider and context scorecard',
    '',
    '| Provider | Context | Pass rate | Avg latency | Input tokens | Output tokens | Estimated cost |',
    '|---|---:|---:|---:|---:|---:|---:|'
  ];
  for (const row of groups) lines.push(`| ${row.provider} | ${row.contextMode} | ${(row.passRate * 100).toFixed(1)}% (${row.passed}/${row.runs}) | ${row.avgLatencyMs} ms | ${row.inputTokens} | ${row.outputTokens} | ${row.costUsd === null ? 'not configured' : ');
  lines.push('', '## Scoped-context savings', '', '| Provider | Broadcast input tokens | Scoped input tokens | Estimated savings |', '|---|---:|---:|---:|');
  for (const provider of [...new Set(groups.map((row) => row.provider))]) {
    const scoped = groups.find((row) => row.provider === provider && row.contextMode === 'scoped');
    const broadcast = groups.find((row) => row.provider === provider && row.contextMode === 'broadcast');
    if (!scoped || !broadcast) continue;
    const savings = broadcast.inputTokens ? (1 - scoped.inputTokens / broadcast.inputTokens) * 100 : 0;
    lines.push(`| ${provider} | ${broadcast.inputTokens} | ${scoped.inputTokens} | ${savings.toFixed(1)}% |`);
  }
  lines.push('', '## Run notes', '', `- Task definitions: ${scorecard.taskCount}; selected tasks: ${scorecard.selectedTaskCount}.`, `- Truncated by run cap: ${scorecard.truncated ? 'yes' : 'no'}.`, '- Token counts are estimated from context/output text unless the connected runner supplies usage metadata.', '- Cost is omitted unless per-provider input/output pricing is configured.', '- Live adapter uses a preconfigured K.E.Y benchmark workspace and existing provider connections; it does not read provider credentials into the benchmark runner.');
  return lines.join('\n') + '\n';
}

const results = [];
let accumulatedCost = 0;
for (let index = 0; index < selected.length; index += 1) {
  const item = selected[index];
  const startedAt = Date.now();
  try {
    const outcome = await adapter.runTask({ ...item, index });
    const latencyMs = Number(outcome.latencyMs) || Date.now() - startedAt;
    const inputTokens = Number(outcome.inputTokens) || estimateTokens(item.task.objective);
    const outputTokens = Number(outcome.outputTokens) || estimateTokens(outcome.output);
    const costUsd = costFor(item.provider, inputTokens, outputTokens);
    if (costUsd !== null) accumulatedCost += costUsd;
    const evaluation = evaluate(item.task, outcome);
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: outcome.status || 'failed',
      passed: evaluation.passed, missingSignals: evaluation.missingSignals,
      latencyMs, inputTokens, outputTokens, costUsd,
      simulated: outcome.simulated === true
    });
    process.stdout.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ${evaluation.passed ? 'PASS' : 'FAIL'}\n`);
    if (costCap !== null && accumulatedCost > costCap) {
      process.stderr.write('Cost ceiling reached; stopping before starting another run.\n');
      break;
    }
  } catch (error) {
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: 'failed', passed: false,
      missingSignals: [], latencyMs: Date.now() - startedAt,
      inputTokens: estimateTokens(item.task.objective), outputTokens: 0, costUsd: null,
      simulated: adapterName === 'fixture', error: String(error?.message || 'Benchmark adapter failed').slice(0, 180)
    });
    process.stderr.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ERROR\n`);
  }
}
const groups = aggregate(results);
const scorecard = {
  schemaVersion: '1.0.0', datasetVersion: catalog.version, suite, adapter: adapterName,
  simulated: adapterName === 'fixture', generatedAt: new Date().toISOString(),
  taskCount: allTasks.length, selectedTaskCount: tasks.length,
  plannedRuns: selected.length, completedRuns: results.length,
  contextModes: contexts, providers, truncated: selected.length < planned.length,
  maxCostUsd: costCap, accumulatedEstimatedCostUsd: Number(accumulatedCost.toFixed(6)),
  results, groups
};
const report = markdown(scorecard, groups);
await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, 'scorecard.json'), JSON.stringify(scorecard, null, 2) + '\n');
await writeFile(resolve(outputDir, 'scorecard.md'), report);
await writeFile(resolve(outputDir, 'run-results.json'), JSON.stringify(results, null, 2) + '\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
const failures = results.filter((result) => !result.passed).length;
process.stdout.write(`Benchmark complete: ${results.length} runs, ${failures} heuristic failures. Scorecard: ${resolve(outputDir, 'scorecard.md')}\n`);
if (adapterName === 'fixture' && results.some((result) => !result.simulated)) process.exitCode = 1;
if (results.length === 0) process.exitCode = 1;
 + row.costUsd.toFixed(6)} | ${row.avgCostPerTaskUsd === null ? 'not configured' : ');
  lines.push('', '## Scoped-context savings', '', '| Provider | Broadcast input tokens | Scoped input tokens | Estimated savings |', '|---|---:|---:|---:|');
  for (const provider of [...new Set(groups.map((row) => row.provider))]) {
    const scoped = groups.find((row) => row.provider === provider && row.contextMode === 'scoped');
    const broadcast = groups.find((row) => row.provider === provider && row.contextMode === 'broadcast');
    if (!scoped || !broadcast) continue;
    const savings = broadcast.inputTokens ? (1 - scoped.inputTokens / broadcast.inputTokens) * 100 : 0;
    lines.push(`| ${provider} | ${broadcast.inputTokens} | ${scoped.inputTokens} | ${savings.toFixed(1)}% |`);
  }
  lines.push('', '## Run notes', '', `- Task definitions: ${scorecard.taskCount}; selected tasks: ${scorecard.selectedTaskCount}.`, `- Truncated by run cap: ${scorecard.truncated ? 'yes' : 'no'}.`, '- Token counts are estimated from context/output text unless the connected runner supplies usage metadata.', '- Cost is omitted unless per-provider input/output pricing is configured.', '- Live adapter uses a preconfigured K.E.Y benchmark workspace and existing provider connections; it does not read provider credentials into the benchmark runner.');
  return lines.join('\n') + '\n';
}

const results = [];
let accumulatedCost = 0;
for (let index = 0; index < selected.length; index += 1) {
  const item = selected[index];
  const startedAt = Date.now();
  try {
    const outcome = await adapter.runTask({ ...item, index });
    const latencyMs = Number(outcome.latencyMs) || Date.now() - startedAt;
    const inputTokens = Number(outcome.inputTokens) || estimateTokens(item.task.objective);
    const outputTokens = Number(outcome.outputTokens) || estimateTokens(outcome.output);
    const costUsd = costFor(item.provider, inputTokens, outputTokens);
    if (costUsd !== null) accumulatedCost += costUsd;
    const evaluation = evaluate(item.task, outcome);
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: outcome.status || 'failed',
      passed: evaluation.passed, missingSignals: evaluation.missingSignals,
      latencyMs, inputTokens, outputTokens, costUsd,
      simulated: outcome.simulated === true
    });
    process.stdout.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ${evaluation.passed ? 'PASS' : 'FAIL'}\n`);
    if (costCap !== null && accumulatedCost > costCap) {
      process.stderr.write('Cost ceiling reached; stopping before starting another run.\n');
      break;
    }
  } catch (error) {
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: 'failed', passed: false,
      missingSignals: [], latencyMs: Date.now() - startedAt,
      inputTokens: estimateTokens(item.task.objective), outputTokens: 0, costUsd: null,
      simulated: adapterName === 'fixture', error: String(error?.message || 'Benchmark adapter failed').slice(0, 180)
    });
    process.stderr.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ERROR\n`);
  }
}
const groups = aggregate(results);
const scorecard = {
  schemaVersion: '1.0.0', datasetVersion: catalog.version, suite, adapter: adapterName,
  simulated: adapterName === 'fixture', generatedAt: new Date().toISOString(),
  taskCount: allTasks.length, selectedTaskCount: tasks.length,
  plannedRuns: selected.length, completedRuns: results.length,
  contextModes: contexts, providers, truncated: selected.length < planned.length,
  maxCostUsd: costCap, accumulatedEstimatedCostUsd: Number(accumulatedCost.toFixed(6)),
  results, groups
};
const report = markdown(scorecard, groups);
await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, 'scorecard.json'), JSON.stringify(scorecard, null, 2) + '\n');
await writeFile(resolve(outputDir, 'scorecard.md'), report);
await writeFile(resolve(outputDir, 'run-results.json'), JSON.stringify(results, null, 2) + '\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
const failures = results.filter((result) => !result.passed).length;
process.stdout.write(`Benchmark complete: ${results.length} runs, ${failures} heuristic failures. Scorecard: ${resolve(outputDir, 'scorecard.md')}\n`);
if (adapterName === 'fixture' && results.some((result) => !result.simulated)) process.exitCode = 1;
if (results.length === 0) process.exitCode = 1;
 + row.avgCostPerTaskUsd.toFixed(6)} |`);
  lines.push('', '## Scoped-context savings', '', '| Provider | Broadcast input tokens | Scoped input tokens | Estimated savings |', '|---|---:|---:|---:|');
  for (const provider of [...new Set(groups.map((row) => row.provider))]) {
    const scoped = groups.find((row) => row.provider === provider && row.contextMode === 'scoped');
    const broadcast = groups.find((row) => row.provider === provider && row.contextMode === 'broadcast');
    if (!scoped || !broadcast) continue;
    const savings = broadcast.inputTokens ? (1 - scoped.inputTokens / broadcast.inputTokens) * 100 : 0;
    lines.push(`| ${provider} | ${broadcast.inputTokens} | ${scoped.inputTokens} | ${savings.toFixed(1)}% |`);
  }
  lines.push('', '## Run notes', '', `- Task definitions: ${scorecard.taskCount}; selected tasks: ${scorecard.selectedTaskCount}.`, `- Truncated by run cap: ${scorecard.truncated ? 'yes' : 'no'}.`, '- Token counts are estimated from context/output text unless the connected runner supplies usage metadata.', '- Cost is omitted unless per-provider input/output pricing is configured.', '- Live adapter uses a preconfigured K.E.Y benchmark workspace and existing provider connections; it does not read provider credentials into the benchmark runner.');
  return lines.join('\n') + '\n';
}

const results = [];
let accumulatedCost = 0;
for (let index = 0; index < selected.length; index += 1) {
  const item = selected[index];
  const startedAt = Date.now();
  try {
    const outcome = await adapter.runTask({ ...item, index });
    const latencyMs = Number(outcome.latencyMs) || Date.now() - startedAt;
    const inputTokens = Number(outcome.inputTokens) || estimateTokens(item.task.objective);
    const outputTokens = Number(outcome.outputTokens) || estimateTokens(outcome.output);
    const costUsd = costFor(item.provider, inputTokens, outputTokens);
    if (costUsd !== null) accumulatedCost += costUsd;
    const evaluation = evaluate(item.task, outcome);
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: outcome.status || 'failed',
      passed: evaluation.passed, missingSignals: evaluation.missingSignals,
      latencyMs, inputTokens, outputTokens, costUsd,
      simulated: outcome.simulated === true
    });
    process.stdout.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ${evaluation.passed ? 'PASS' : 'FAIL'}\n`);
    if (costCap !== null && accumulatedCost > costCap) {
      process.stderr.write('Cost ceiling reached; stopping before starting another run.\n');
      break;
    }
  } catch (error) {
    results.push({
      taskId: item.task.id, category: item.task.category, provider: item.provider,
      contextMode: item.contextMode, status: 'failed', passed: false,
      missingSignals: [], latencyMs: Date.now() - startedAt,
      inputTokens: estimateTokens(item.task.objective), outputTokens: 0, costUsd: null,
      simulated: adapterName === 'fixture', error: String(error?.message || 'Benchmark adapter failed').slice(0, 180)
    });
    process.stderr.write(`[${index + 1}/${selected.length}] ${item.task.id} · ${item.provider} · ${item.contextMode} · ERROR\n`);
  }
}
const groups = aggregate(results);
const scorecard = {
  schemaVersion: '1.0.0', datasetVersion: catalog.version, suite, adapter: adapterName,
  simulated: adapterName === 'fixture', generatedAt: new Date().toISOString(),
  taskCount: allTasks.length, selectedTaskCount: tasks.length,
  plannedRuns: selected.length, completedRuns: results.length,
  contextModes: contexts, providers, truncated: selected.length < planned.length,
  maxCostUsd: costCap, accumulatedEstimatedCostUsd: Number(accumulatedCost.toFixed(6)),
  results, groups
};
const report = markdown(scorecard, groups);
await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, 'scorecard.json'), JSON.stringify(scorecard, null, 2) + '\n');
await writeFile(resolve(outputDir, 'scorecard.md'), report);
await writeFile(resolve(outputDir, 'run-results.json'), JSON.stringify(results, null, 2) + '\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
const failures = results.filter((result) => !result.passed).length;
process.stdout.write(`Benchmark complete: ${results.length} runs, ${failures} heuristic failures. Scorecard: ${resolve(outputDir, 'scorecard.md')}\n`);
if (adapterName === 'fixture' && results.some((result) => !result.simulated)) process.exitCode = 1;
if (results.length === 0) process.exitCode = 1;
