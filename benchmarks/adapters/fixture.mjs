export async function runTask({ task, provider, contextMode, index }) {
  const output = [
    `Benchmark fixture response for ${task.id} using ${provider}.`,
    `Context strategy: ${contextMode}.`,
    ...task.requiredSignals
  ].join('\n');
  const inputText = task.objective + task.steps.map((step) => step.instructions).join(' ');
  return {
    status: 'completed',
    output,
    latencyMs: 25 + (index % 7) * 3,
    inputTokens: Math.ceil(inputText.length / 4) + (contextMode === 'broadcast' ? 180 : 70),
    outputTokens: Math.ceil(output.length / 4),
    simulated: true
  };
}
