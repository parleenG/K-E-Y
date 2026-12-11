export function calculateEstimatedCost(model, inputTokens, outputTokens) {
  const inputRate = model?.inputCostPer1M;
  const outputRate = model?.outputCostPer1M;
  if (
    !Number.isFinite(inputRate) || inputRate < 0 ||
    !Number.isFinite(outputRate) || outputRate < 0 ||
    !Number.isFinite(inputTokens) || inputTokens < 0 ||
    !Number.isFinite(outputTokens) || outputTokens < 0
  ) {
    return null;
  }
  return (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * outputRate;
}

export function sumEstimatedCosts(items) {
  if (!Array.isArray(items)) return null;
  let total = 0;
  for (const item of items) {
    if (!Number.isFinite(item?.estimatedCost) || item.estimatedCost < 0) return null;
    total += item.estimatedCost;
  }
  return total;
}
