const CONTEXT_WINDOW_FIELDS = [
  'context_window',
  'context_length',
  'max_context_length',
  'max_input_tokens',
  'inputTokenLimit'
];

const OUTPUT_LIMIT_FIELDS = [
  'max_output_tokens',
  'max_tokens',
  'outputTokenLimit'
];

function firstPositiveInteger(source, fields) {
  for (const field of fields) {
    const value = source?.[field];
    if (Number.isSafeInteger(value) && value > 0) return value;
  }
  return null;
}

function modelRecord(model, { id, name, contextWindow, maxOutputTokens } = {}) {
  const modelId = typeof id === 'string' ? id.trim() : '';
  if (!modelId) return null;

  return {
    id: modelId,
    name: (typeof name === 'string' && name.trim()) ? name.trim() : modelId,
    contextWindow: contextWindow ?? firstPositiveInteger(model, CONTEXT_WINDOW_FIELDS),
    maxOutputTokens: maxOutputTokens ?? firstPositiveInteger(model, OUTPUT_LIMIT_FIELDS),
    lifecycle: typeof model?.lifecycle === 'string' ? model.lifecycle : null,
    inputModalities: Array.isArray(model?.input_modalities)
      ? model.input_modalities
      : Array.isArray(model?.architecture?.input_modalities)
        ? model.architecture.input_modalities
        : null,
    outputModalities: Array.isArray(model?.output_modalities)
      ? model.output_modalities
      : Array.isArray(model?.architecture?.output_modalities)
        ? model.architecture.output_modalities
        : null
  };
}

function joinEndpoint(baseUrl, path) {
  const normalizedBase = String(baseUrl || '').replace(/\/$/, '');
  return normalizedBase + path;
}

export function providerModelsUrl(provider, baseUrl) {
  const normalizedBase = String(baseUrl || '').replace(/\/$/, '');
  if (provider === 'perplexity') return joinEndpoint(normalizedBase, '/router/v1/models');
  if (provider === 'deepseek') {
    const rootBase = normalizedBase.endsWith('/v1')
      ? normalizedBase.slice(0, -3)
      : normalizedBase;
    return joinEndpoint(rootBase, '/models');
  }
  if (provider === 'anthropic') return joinEndpoint(normalizedBase, '/models?limit=1000&lifecycle%5B%5D=active');
  return joinEndpoint(normalizedBase, '/models');
}

function isAvailableModel(model) {
  if (!model || model.lifecycle === 'retired' || model.lifecycle === 'deprecated') return false;
  if (typeof model.shutdown_date === 'string') {
    const shutdownTime = Date.parse(model.shutdown_date);
    if (Number.isFinite(shutdownTime) && shutdownTime <= Date.now()) return false;
  }
  return true;
}

export function normalizeProviderModels(provider, payload) {
  if (provider === 'gemini') {
    return (Array.isArray(payload?.models) ? payload.models : [])
      .filter((model) => typeof model?.name === 'string' && model.name.trim() && (model.supportedGenerationMethods || []).includes('generateContent'))
      .map((model) => modelRecord(model, {
        id: String(model.name || '').split('/').pop(),
        name: model.displayName || model.name,
        contextWindow: firstPositiveInteger(model, ['inputTokenLimit']),
        maxOutputTokens: firstPositiveInteger(model, ['outputTokenLimit'])
      }))
      .filter(Boolean);
  }

  const records = Array.isArray(payload?.data) ? payload.data : [];
  return records
    .filter(isAvailableModel)
    .map((model) => modelRecord(model, {
      id: model.id,
      name: model.display_name || model.name || model.id
    }))
    .filter(Boolean);
}
