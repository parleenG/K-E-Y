const COLUMNS = [
  ['createdAt', 'Run date'],
  ['objective', 'Objective'],
  ['runStatus', 'Run status'],
  ['taskTitle', 'Task'],
  ['taskStatus', 'Task status'],
  ['provider', 'Provider'],
  ['model', 'Model'],
  ['inputTokens', 'Input tokens'],
  ['outputTokens', 'Output tokens'],
  ['estimatedCost', 'Estimated cost USD'],
  ['latencyMs', 'Latency ms'],
  ['fallbackUsed', 'Fallback used']
];

export function buildUsageLedgerRows(runs) {
  if (!Array.isArray(runs)) return [];
  return runs.flatMap((run) => (Array.isArray(run?.tasks) ? run.tasks : []).map((task) => ({
    createdAt: run.createdAt || '',
    objective: run.objective || '',
    runStatus: run.status || 'unknown',
    taskTitle: task.title || task.id || 'Task',
    taskStatus: task.status || 'unknown',
    provider: task.providerId || '',
    model: task.modelId || '',
    inputTokens: task.usageReported ? task.inputTokens : null,
    outputTokens: task.usageReported ? task.outputTokens : null,
    estimatedCost: Number.isFinite(task.estimatedCost) ? task.estimatedCost : null,
    latencyMs: Number.isFinite(task.latencyMs) ? task.latencyMs : null,
    fallbackUsed: Boolean(task.fallbackUsed)
  })));
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  let text = String(value);
  if (/^[\s]*[=+@\-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function usageRowsToCsv(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];
  return [
    COLUMNS.map(([, label]) => csvCell(label)).join(','),
    ...safeRows.map((row) => COLUMNS.map(([key]) => csvCell(row?.[key])).join(','))
  ].join('\r\n');
}
