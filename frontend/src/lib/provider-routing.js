const RATE_LIMIT_COOLDOWN_MS = 60_000;
const DEFAULT_SAMPLE_LIMIT = 12;

export function buildProviderTelemetry(runs = [], {
  now = Date.now(),
  maxSamplesPerProvider = DEFAULT_SAMPLE_LIMIT,
  cooldownMs = RATE_LIMIT_COOLDOWN_MS
} = {}) {
  const observations = new Map();

  for (const run of Array.isArray(runs) ? runs : []) {
    for (const task of Array.isArray(run?.tasks) ? run.tasks : []) {
      if (!task?.providerId || !['completed', 'failed'].includes(task.status)) continue;
      const timestamp = Date.parse(task.updatedAt || run.updatedAt || run.createdAt || '') || 0;
      const rows = observations.get(task.providerId) || [];
      rows.push({
        status: task.status,
        latencyMs: Number.isFinite(Number(task.latencyMs)) && Number(task.latencyMs) > 0
          ? Number(task.latencyMs)
          : null,
        errorCode: typeof task.errorCode === 'string' ? task.errorCode : null,
        timestamp
      });
      observations.set(task.providerId, rows);
    }
  }

  return Object.fromEntries([...observations.entries()].map(([providerId, rows]) => {
    const samples = rows
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, Math.max(1, Math.min(50, Number(maxSamplesPerProvider) || DEFAULT_SAMPLE_LIMIT)));
    const successes = samples.filter((item) => item.status === 'completed').length;
    const failures = samples.length - successes;
    const latencySamples = samples.filter((item) => item.latencyMs != null);
    const averageLatencyMs = latencySamples.length
      ? latencySamples.reduce((sum, item) => sum + item.latencyMs, 0) / latencySamples.length
      : null;
    const lastRateLimit = samples.find((item) => item.errorCode === 'PROVIDER_RATE_LIMITED');
    const cooldownUntil = lastRateLimit ? lastRateLimit.timestamp + cooldownMs : 0;
    let consecutiveFailures = 0;
    for (const sample of samples) {
      if (sample.status !== 'failed') break;
      consecutiveFailures += 1;
    }

    return [providerId, {
      sampleCount: samples.length,
      successes,
      failures,
      successRate: samples.length ? successes / samples.length : null,
      averageLatencyMs,
      consecutiveFailures,
      cooldownUntil,
      rateLimited: cooldownUntil > now
    }];
  }));
}

function isUsableTelemetry(telemetry) {
  return telemetry && Number(telemetry.sampleCount) > 0;
}

export function selectProviderRoute({
  providers = [],
  agent = null,
  task = {},
  routingStrategy = 'balanced',
  excludeProviderIds = [],
  providerTelemetry = {},
  now = Date.now()
} = {}) {
  const eligibleProviders = providers.filter((provider) => {
    if (!provider?.enabled || excludeProviderIds.includes(provider.id)) return false;
    if (!['connected', 'tested', 'configured'].includes(provider.status)) return false;
    if (!(provider.models || []).some((model) => model.enabled !== false)) return false;
    const telemetry = providerTelemetry[provider.id];
    return !telemetry?.rateLimited && !(Number(telemetry?.cooldownUntil) > now);
  });

  if (eligibleProviders.length === 0) return null;

  if (agent?.preferredProviderId && agent?.preferredModelId && agent.preferredModelId !== 'auto') {
    const preferredProvider = eligibleProviders.find((provider) => provider.id === agent.preferredProviderId);
    const preferredModel = preferredProvider?.models?.find(
      (model) => model.id === agent.preferredModelId && model.enabled !== false
    );
    if (preferredProvider && preferredModel) {
      return {
        provider: preferredProvider,
        model: preferredModel,
        reason: `Pinned agent preference (${preferredProvider.name} · ${preferredModel.name})`
      };
    }
  }

  const candidates = [];
  for (const provider of eligibleProviders) {
    const telemetry = providerTelemetry[provider.id];
    for (const model of provider.models || []) {
      if (model.enabled === false) continue;
      let score = 50;

      const requiredCapabilities = task?.requiredCapabilities || agent?.capabilities || [];
      const matchedCapabilities = requiredCapabilities.filter(
        (capability) => (model.capabilities || []).includes(capability)
      ).length;
      score += matchedCapabilities * 12;

      if (provider.status === 'tested') score += 15;

      if (routingStrategy === 'cost') {
        if (model.tier === 'fast') score += 30;
        if (model.tier === 'balanced') score += 18;
        const hasKnownPricing = Number.isFinite(model.inputCostPer1M)
          && Number.isFinite(model.outputCostPer1M)
          && model.inputCostPer1M >= 0
          && model.outputCostPer1M >= 0;
        if (hasKnownPricing) {
          const unitPrice = model.inputCostPer1M + model.outputCostPer1M;
          score += unitPrice === 0 ? 20 : Math.max(0, 16 - Math.log10(1 + unitPrice) * 5);
        }
      } else if (routingStrategy === 'quality') {
        if (model.tier === 'frontier') score += 35;
        if (model.tier === 'balanced') score += 15;
      } else {
        if (task?.complexity === 'high' && model.tier === 'frontier') score += 28;
        else if (task?.complexity === 'low' && model.tier === 'fast') score += 25;
        else if (model.tier === 'balanced') score += 24;
      }

      if (isUsableTelemetry(telemetry) && telemetry.sampleCount >= 2) {
        if (telemetry.successRate >= 0.9) score += 12;
        else if (telemetry.successRate >= 0.75) score += 6;
        else if (telemetry.successRate < 0.5) score -= 18;
        if (telemetry.consecutiveFailures >= 3) score -= 8;
      }

      if (Number.isFinite(telemetry?.averageLatencyMs)) {
        if (telemetry.averageLatencyMs <= 1500) score += 10;
        else if (telemetry.averageLatencyMs <= 4000) score += 6;
        else if (telemetry.averageLatencyMs <= 10000) score += 2;
        else if (telemetry.averageLatencyMs >= 20000) score -= 8;
      }

      candidates.push({ provider, model, score, telemetry });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best) return null;

  const signals = [];
  if (best.telemetry?.sampleCount >= 2) {
    signals.push(`${Math.round(best.telemetry.successRate * 100)}% recent success`);
  }
  if (Number.isFinite(best.telemetry?.averageLatencyMs)) {
    signals.push(`${Math.round(best.telemetry.averageLatencyMs)} ms avg latency`);
  }
  return {
    provider: best.provider,
    model: best.model,
    reason: `${routingStrategy.toUpperCase()} route → ${best.provider.name} (${best.model.name})${signals.length ? ' · ' + signals.join(' · ') : ''}`
  };
}

export function buildFallbackRoutes({
  providers = [],
  agent = null,
  task = {},
  routingStrategy = 'balanced',
  providerTelemetry = {},
  primaryProviderId = null,
  maxFallbacks = 2
} = {}) {
  const routes = [];
  const excluded = primaryProviderId ? [primaryProviderId] : [];
  const limit = Math.max(0, Math.min(3, Number(maxFallbacks) || 0));
  for (let index = 0; index < limit; index += 1) {
    const route = selectProviderRoute({
      providers,
      agent: { ...agent, preferredProviderId: null, preferredModelId: 'auto' },
      task,
      routingStrategy,
      providerTelemetry,
      excludeProviderIds: excluded
    });
    if (!route?.provider?.serverConnectionId || !route?.model?.id) break;
    routes.push({
      providerConnectionId: route.provider.serverConnectionId,
      providerType: route.provider.typeId,
      modelId: route.model.id
    });
    excluded.push(route.provider.id);
  }
  return routes;
}
