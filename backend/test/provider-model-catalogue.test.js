import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProviderModels, providerModelsUrl } from '../src/providers/model-catalogue.js';

test('DeepSeek discovery uses its documented models endpoint without a legacy /v1 prefix', () => {
  assert.equal(providerModelsUrl('deepseek', 'https://api.deepseek.com/v1'), 'https://api.deepseek.com/models');
  const models = normalizeProviderModels('deepseek', {
    data: [{ id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', context_window: 1048576, max_output_tokens: 393216 }]
  });
  assert.deepEqual(models.map(({ id, name, contextWindow, maxOutputTokens }) => ({ id, name, contextWindow, maxOutputTokens })), [
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', contextWindow: 1048576, maxOutputTokens: 393216 }
  ]);
});

test('Anthropic discovery requests active models and maps the documented context fields', () => {
  assert.equal(
    providerModelsUrl('anthropic', 'https://api.anthropic.com/v1'),
    'https://api.anthropic.com/v1/models?limit=1000&lifecycle%5B%5D=active'
  );
  const models = normalizeProviderModels('anthropic', {
    data: [
      { id: 'claude-sonnet-current', display_name: 'Claude Sonnet', lifecycle: 'active', max_input_tokens: 200000, max_tokens: 64000 },
      { id: 'claude-old', display_name: 'Old Claude', lifecycle: 'retired', max_input_tokens: 100000 },
      { id: 'claude-deprecated', display_name: 'Deprecated Claude', lifecycle: 'deprecated', max_input_tokens: 100000 }
    ]
  });
  assert.deepEqual(models.map(({ id, name, contextWindow, maxOutputTokens }) => ({ id, name, contextWindow, maxOutputTokens })), [
    { id: 'claude-sonnet-current', name: 'Claude Sonnet', contextWindow: 200000, maxOutputTokens: 64000 }
  ]);
});

test('Gemini discovery keeps only models that support generateContent', () => {
  const models = normalizeProviderModels('gemini', {
    models: [
      { name: 'models/gemini-live', displayName: 'Gemini Live', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 100000, outputTokenLimit: 8000 },
      { name: 'models/gemini-embed', displayName: 'Gemini Embedding', supportedGenerationMethods: ['embedContent'], inputTokenLimit: 1000 },
      { name: 'models/gemini-missing-id', supportedGenerationMethods: ['generateContent'] }
    ]
  });
  assert.deepEqual(models.map(({ id, contextWindow, maxOutputTokens }) => ({ id, contextWindow, maxOutputTokens })), [
    { id: 'gemini-live', contextWindow: 100000, maxOutputTokens: 8000 }
  ]);
});

test('OpenAI-compatible discovery accepts provider-specific context metadata and preserves modalities', () => {
  const mistral = normalizeProviderModels('mistral', {
    data: [{ id: 'mistral-current', name: 'Mistral Current', max_context_length: 128000, input_modalities: ['text', 'image'], output_modalities: ['text'] }]
  });
  assert.equal(mistral[0].contextWindow, 128000);
  assert.deepEqual(mistral[0].inputModalities, ['text', 'image']);
  assert.deepEqual(mistral[0].outputModalities, ['text']);

  const openRouter = normalizeProviderModels('openrouter', {
    data: [{ id: 'provider/model', name: 'Provider Model', context_length: 262144 }]
  });
  assert.equal(openRouter[0].contextWindow, 262144);
});

test('model discovery excludes models whose announced shutdown date has passed', () => {
  const models = normalizeProviderModels('openai', {
    data: [
      { id: 'still-available', shutdown_date: '2999-01-01' },
      { id: 'already-shut-down', shutdown_date: '2000-01-01' }
    ]
  });
  assert.deepEqual(models.map((model) => model.id), ['still-available']);
});

test('model discovery ignores malformed records and does not invent IDs', () => {
  assert.deepEqual(normalizeProviderModels('openai', { data: [{ name: 'No ID' }, null, { id: 'valid-model' }] }).map((model) => model.id), ['valid-model']);
});
