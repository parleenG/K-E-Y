/**
 * ProvidersPage - Premium Provider & Model Management Centre
 *
 * Complete Phase 1 redesign of the Providers page into a premium
 * AI Provider & Model Management Centre with official provider logos,
 * connection management, real model catalogue, and subscription limits.
 */
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Container, Row, Col } from 'react-bootstrap';
import ProviderLogo from './ProviderLogo';
import './landing-page.css';
import './app-shell-polish.css';

// Subscription tier limits (from directive: Free(2), Plus(4), Pro(7), Team(15), Ultimate(Unlimited))
const SUBSCRIPTION_LIMITS = {
  free: 2,
  plus: 4,
  pro: 7,
  team: 15,
  ultimate: null, // unlimited
};

// Provider categories for filtering
const PROVIDER_CATEGORIES = [
  { value: 'all', label: 'All Providers' },
  { value: 'model_provider', label: 'Model Providers' },
  { value: 'local_model', label: 'Local Models' },
  { value: 'agent_runtime', label: 'Agent Runtimes' },
  { value: 'research_service', label: 'Research Services' },
  { value: 'coding_agent', label: 'Coding Agents' },
];

// Subscription tier options
const SUBSCRIPTION_TIERS = [
  { value: 'free', label: 'Free', limit: SUBSCRIPTION_LIMITS.free, color: 'text-emerald-400' },
  { value: 'plus', label: 'Plus', limit: SUBSCRIPTION_LIMITS.plus, color: 'text-sky-400' },
  { value: 'pro', label: 'Pro', limit: SUBSCRIPTION_LIMITS.pro, color: 'text-amber-400' },
  { value: 'team', label: 'Team', limit: SUBSCRIPTION_LIMITS.team, color: 'text-lime-400' },
  { value: 'ultimate', label: 'Ultimate', limit: SUBSCRIPTION_LIMITS.ultimate, color: 'text-rose-400' },
];

// ============================================================
// ProviderConnectionStatus - Visual status badge
// ============================================================

function ProviderConnectionStatus({ status }) {
  const styles = {
    connected: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    connecting: 'bg-amber-100 text-amber-800 border-amber-200',
    disconnected: 'bg-rose-100 text-rose-800 border-rose-200',
    error: 'bg-rose-100 text-rose-800 border-rose-200',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium ${styles[status] || styles.disconnected}`}>
      {status}
    </span>
  );
}

// ============================================================
// ProviderTierBadge - Subscription tier indicator
// ============================================================

function ProviderTierBadge({ tier }) {
  const tierConfig = SUBSCRIPTION_TIERS.find((t) => t.value === tier) || SUBSCRIPTION_TIERS[SUBSCRIPTION_TIERS.length - 1];
  const isUnlimited = tierConfig.limit === null;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium ${tierConfig.color} ${isUnlimited ? 'underline' : ''}`}>
      {tierConfig.label}{isUnlimited ? ' • Unlimited' : ` • ${tierConfig.limit || 'Unlimited'} models`}
    </span>
  );
}

// ============================================================
// ModelCard - Individual model display card
// ============================================================

function ModelCard({ model, onToggle, onSelect }) {
  const { id, name, tier, capabilities, contextWindow, enabled } = model;
  const tierLabel = tier || 'balanced';
  const isEnabled = enabled !== false;

  return (
    <div
      key={id}
      className="group bg-slate-950 rounded-xl border border-slate-700 p-3 transition-all hover:border-slate-600 cursor-pointer"
      onClick={() => onSelect(model)}
    >
      <div className="flex items-start gap-2">
        <ProviderLogo providerId={id} size="sm" className="flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-medium text-slate-100 line-clamp-1">{name}</h4>
          <p className="text-xs text-slate-500 line-clamp-1">{tierLabel} • {contextWindow.toLocaleString()} ctx</p>
        </div>
        <ProviderConnectionStatus status={isEnabled ? 'connected' : 'disconnected'} />
      </div>
      <div className="mt-2 flex gap-1.5">
        {capabilities?.slice(0, 3).map((cap) => (
          <span
            key={cap}
            className="text-[10px] px-1 py-0.5 rounded bg-slate-800 text-slate-400"
          >
            {cap}
          </span>
        ))}
        {capabilities && capabilities.length > 3 && (
          <span className="text-[10px] px-1 py-0.5 rounded bg-slate-800 text-slate-400">+{capabilities.length - 3}</span>
        )}
      </div>
    </div>
  );
}

// ============================================================
// ProviderCard - Individual provider connection card
// ============================================================

function ProviderCard({ provider, onConnect, onDisconnect, onModelSelect }) {
  const { id, typeId, name, baseUrl, organizationId, enabled, status, models, lastTestedAt, lastLatencyMs, lastError } = provider;
  const providerLogos = {
    gemini: 'gemini', openai: 'openai', anthropic: 'anthropic',
    deepseek: 'deepseek', groq: 'groq', xai: 'xai',
    mistral: 'mistral', perplexity: 'perplexity', openrouter: 'openrouter',
    ollama: 'ollama', lmstudio: 'lmstudio', 'claude-code': 'claude-code',
    'openai-codex': 'openai-codex', langgraph: 'langgraph', crewai: 'crewai',
  };
  const logoKey = providerLogos[typeId] || typeId;
  const category = typeId === 'ollama' || typeId === 'lmstudio' ? 'local_model' : typeId === 'perplexity' ? 'research_service' : typeId === 'crewai' ? 'coding_agent' : 'model_provider';
  const tierLimit = SUBSCRIPTION_LIMITS['ultimate'] ? 'Unlimited' : 'N/A'; // Will be calculated per-user
  const connectionStatus = status === 'connected' ? 'Connected' : status === 'connecting' ? 'Connecting' : 'Disconnected';

  return (
    <div key={id} className="group bg-slate-950 rounded-xl border border-slate-700 p-4 transition-all hover:border-slate-600 cursor-pointer">
      <div className="flex items-start gap-3">
        <ProviderLogo providerId={logoKey} size="sm" className="flex-shrink-0 w-8 h-8" />
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-medium text-slate-100">{name}</h3>
          <p className="text-xs text-slate-500">
            {baseUrl || 'No base URL configured'}
          </p>
          {organizationId && <p className="text-[10px] text-slate-500">Organization: {organizationId}</p>}
          {models && models.length > 0 && (
            <p className="text-[10px] text-slate-500">
              {models.length} models available
            </p>
          )}
        </div>
        <ProviderConnectionStatus status={status} />
      </div>
      {status === 'connected' && (
        <div className="mt-3 pt-3 border-t border-slate-700">
          <p className="text-[10px] text-slate-500">Integration limit: <span className="font-medium">{tierLimit} models</span></p>
          {lastTestedAt && (
            <p className="text-[10px] text-slate-500 mt-1">
              Last validated: {new Date(lastTestedAt).toLocaleDateString()}
            </p>
          )}
          {lastLatencyMs && (
            <p className="text-[10px] text-slate-500 mt-1">
              Avg latency: {lastLatencyMs}ms
            </p>
          )}
        </div>
      )}
      {lastError && (
        <div className="mt-3 pt-3 border-t border-rose-300">
          <p className="text-[10px] text-rose-400">{lastError}</p>
        </div>
      )}
    </div>
  );
}

// ============================================================
// ProviderSearchFilters - Search and filter controls
// ============================================================

function ProviderSearchFilters({
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  selectedTier,
  setSelectedTier,
  providerCount,
  modelCount,
}) {
  return (
    <div className="border-b border-slate-700 pb-4 mb-4">
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
        {/* Search bar */}
        <div className="flex-1 sm:w-auto">
          <div className="relative">
            <svg className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path className="stroke-current" d="M21 21l-6-6l-6 6M8 10l6 6l-6 6M16 14l6-6l-6-6" />
            </svg>
            <input
              type="text"
              placeholder="Search providers & models..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-2 w-full rounded-lg bg-slate-800 border border-slate-600 text-slate-100 focus:outline-none focus:border-blue-500 focus:text-slate-100"
              aria-label="Search providers and models"
            />
          </div>
        </div>

        {/* Category filter */}
        <div className="flex items-center gap-2 sm:gap-3">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="rounded-lg bg-slate-800 border border-slate-600 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {PROVIDER_CATEGORIES.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        {/* Subscription tier filter */}
        <div className="flex items-center gap-2 sm:gap-3">
          <select
            value={selectedTier}
            onChange={(e) => setSelectedTier(e.target.value)}
            className="rounded-lg bg-slate-800 border border-slate-600 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {SUBSCRIPTION_TIERS.map((tier) => (
              <option key={tier.value} value={tier.value}>
                {tier.label}
              </option>
            ))}
          </select>
        </div>

        {/* Provider count info */}
        <div className="flex items-center gap-2 text-sm text-slate-500">
          {providerCount} providers • {modelCount} models
        </div>
      </div>
    </div>
  )
}

// ============================================================
// ProvidersPage - Main component
// ============================================================

export default function ProvidersPage({ initialProviders = [], initialModels = [] }) {
  const [providers, setProviders] = useState(initialProviders);
  const [models, setModels] = useState(initialModels);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedTier, setSelectedTier] = useState('all');
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [connectingProviderId, setConnectingProviderId] = useState(null);
  const [editingProvider, setEditingProvider] = useState(null);
  const [newProviderName, setNewProviderName] = useState('');
  const [newProviderBaseUrl, setNewProviderBaseUrl] = useState('');
  const [newProviderType, setNewProviderType] = useState('model_provider');
  const [newProviderAuthType, setNewProviderAuthType] = useState('api_key');
  const [modelSearch, setModelSearch] = useState('');
  const [selectedModelTier, setSelectedModelTier] = useState('all');
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [providerToDisconnect, setProviderToDisconnect] = useState(null);
  const [selectedProviders, setSelectedProviders] = useState([]);

  // Memoized filtered providers
  const filteredProviders = useMemo(() => {
    return providers.filter((provider) => {
      const matchesCategory =
        selectedCategory === 'all' || provider.type === selectedCategory;
      const matchesSearch =
        !searchQuery ||
        provider.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (provider.baseUrl && provider.baseUrl.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesCategory && matchesSearch;
    });
  }, [providers, searchQuery, selectedCategory]);

  // Memoized filtered models
  const filteredModels = useMemo(() => {
    return models.filter((model) => {
      const matchesTier = selectedModelTier === 'all' || (model.tier || 'balanced') === selectedModelTier;
      const matchesSearch =
        !modelSearch ||
        model.name.toLowerCase().includes(modelSearch.toLowerCase()) ||
        model.id.toLowerCase().includes(modelSearch.toLowerCase());
      return matchesTier && matchesSearch;
    });
  }, [models, modelSearch, selectedModelTier]);

  // Subscription limit enforcement
  const getProviderLimit = useCallback((provider) => {
    if (provider.subscriptionTier && SUBSCRIPTION_LIMITS[provider.subscriptionTier]) {
      return SUBSCRIPTION_LIMITS[provider.subscriptionTier];
    }
    // Default to free tier limit if not specified
    return SUBSCRIPTION_LIMITS.free;
  }, []);

  // Available models count under subscription limit
  const availableModelCount = useMemo(() => {
    const limit = getProviderLimit(providers[0]); // Simplified: use first provider's limit
    if (limit === null) return filteredModels.length;
    return Math.max(0, limit - filteredModels.length);
  }, [filteredModels, providers[0]]);

  // Connect modal handling
  const handleConnect = useCallback(async (providerId) => {
    setConnectingProviderId(providerId);
    setShowConnectModal(true);
  }, []);

  const handleConnectSubmit = useCallback(async () => {
    if (!connectingProviderId || !newProviderName.trim()) return;

    const template = PROVIDER_TEMPLATES[connectingProviderId];
    if (!template) return;

    try {
      const response = await fetch('/api/v1/providers/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: connectingProviderId,
          name: newProviderName.trim(),
          baseUrl: newProviderBaseUrl || template.defaultBaseUrl,
          authType: newProviderAuthType,
        }),
      });

      const data = await response.json();
      if (response.ok) {
        setProviders((prev) => upsertServerProvider(prev, data.connection));
        setShowConnectModal(false);
        setNewProviderName('');
        setNewProviderBaseUrl('');
        setNewProviderType('model_provider');
        setNewProviderAuthType('api_key');
      } else {
        throw new Error(data.error?.message || 'Connection failed');
      }
    } catch (error) {
      console.error('Provider connection error:', error);
    }
  }, [connectingProviderId, newProviderName, newProviderBaseUrl, newProviderAuthType]);

  const handleCancelConnect = useCallback(() => {
    setShowConnectModal(false);
    setNewProviderName('');
    setNewProviderBaseUrl('');
    setNewProviderType('model_provider');
    setNewProviderAuthType('api_key');
  }, []);

  const handleDisconnect = useCallback(async (providerId) => {
    setProviderToDisconnect(providerId);
    setShowDisconnectConfirm(true);
  }, []);

  const confirmDisconnect = useCallback(async () => {
    if (!providerToDisconnect) return;
    try {
      await fetch(`/api/v1/providers/${providerToDisconnect}/disconnect`, {
        method: 'POST',
        credentials: 'include',
      });
      setProviders((prev) =>
        prev.filter((p) => p.id !== providerToDisconnect)
      );
    } catch (error) {
      console.error('Provider disconnect error:', error);
    } finally {
      setShowDisconnectConfirm(false);
      setProviderToDisconnect(null);
    }
  }, [providerToDisconnect]);

  const cancelDisconnect = useCallback(() => {
    setShowDisconnectConfirm(false);
    setProviderToDisconnect(null);
  }, []);

  // Render sections
  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-700 bg-slate-950 p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-100">Provider & Model Management</h1>
            <p className="text-sm text-slate-500">
              Manage your AI providers and model catalogue
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowConnectModal(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm text-slate-200 transition"
              aria-label="Add new provider"
            >
              + Add Provider
            </button>
            <button
              onClick={() => setShowDisconnectConfirm(true)}
              disabled={selectedProviders.length === 0}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-sm text-rose-200 transition disabled:opacity-50"
              aria-label="Remove selected providers"
            >
              {selectedProviders.length} selected
            </button>
          </div>
        </div>
      </header>

      {/* Search and Filters */}
      <ProviderSearchFilters
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        selectedTier={selectedTier}
        setSelectedTier={setSelectedTier}
        providerCount={providers.length}
        modelCount={models.length}
      />

      {/* Providers Section */}
      <section className="py-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wider mb-3">Providers</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredProviders.map((provider) => (
                <ProviderCard
                  key={provider.id}
                  provider={provider}
                  onConnect={() => handleConnect(provider.id)}
                  onDisconnect={() => handleDisconnect(provider.id)}
                  onModelSelect={() => {}}
                />
              ))}
              {filteredProviders.length === 0 && (
                <div className="col-span-1 sm:col-span-2 lg:col-span-3 text-center py-8 text-slate-500">
                  No providers connected. Click "Add Provider" to get started.
                </div>
              )}
            </div>
          </div>

          {/* Connect modal sidebar */}
          {showConnectModal && (
            <div className="w-full sm:w-80 bg-slate-950 rounded-xl border border-slate-700 p-4 sm:p-6 max-h-screen overflow-y-auto">
              <h2 className="text-base font-semibold text-slate-100 mb-4">Connect {connectingProviderId}</h2>
              <form
                onSubmit={handleConnectSubmit}
                className="space-y-4"
              >
                <div>
                  <label className="block text-sm text-slate-400 mb-1">Provider Name</label>
                  <input
                    type="text"
                    value={newProviderName}
                    onChange={(e) => setNewProviderName(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-blue-500"
                    required
                    defaultValue={connectingProviderId}
                  />
                </div>
                <div>
                  <label className="block text-sm text-slate-400 mb-1">Base URL (optional)</label>
                  <input
                    type="text"
                    value={newProviderBaseUrl}
                    onChange={(e) => setNewProviderBaseUrl(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-blue-500"
                    placeholder="e.g., https://api.openai.com/v1"
                  />
                </div>
                <div>
                  <label className="block text-sm text-slate-400 mb-1">Authentication Type</label>
                  <select
                    value={newProviderAuthType}
                    onChange={(e) => setNewProviderAuthType(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="api_key">API Key</option>
                    <option value="none_or_token">None / Token (Local Models)</option>
                    <option value="local_cli">Local CLI (Claude Code / Codex)</option>
                  </select>
                </div>
                <div className="flex gap-3">
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition"
                  >
                    Connect
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelConnect}
                    className="flex-1 px-4 py-2 rounded-lg border border-slate-600 hover:bg-slate-700 text-sm text-slate-200 transition"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </section>

      {/* Models Section */}
      <section className="py-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wider mb-3">Model Catalogue</h2>
            <p className="text-xs text-slate-500 mb-3">
              {filteredModels.length} models available
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredModels.map((model) => (
                <ModelCard
                  key={model.id}
                  model={model}
                  onToggle={() => {}}
                  onSelect={() => {}}
                />
              ))}
              {filteredModels.length === 0 && (
                <div className="col-span-3 sm:col-span-3 lg:col-span-3 text-center py-8 text-slate-500">
                  No models available. Connect a provider to discover models.
                </div>
              )}
            </div>
          </div>

          {/* Model tier filter */}
          <div className="hidden sm:flex items-center gap-2">
            <select
              value={selectedModelTier}
              onChange={(e) => setSelectedModelTier(e.target.value)}
              className="rounded-lg bg-slate-800 border border-slate-600 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            >
              <option value="all">All Tiers</option>
              <option value="frontier">Frontier</option>
              <option value="balanced">Balanced</option>
              <option value="fast">Fast</option>
            </select>
          </div>
        </div>
      </section>

      {/* Subscription notice */}
      {providers.length > 0 && (
        <div className="border-t border-slate-700 pt-4 mt-4 text-center">
          <p className="text-xs text-slate-500">
            {selectedTier === 'ultimate'
              ? 'Ultimate subscription: Unlimited model connections'
              : `Subscription tier: <span className="font-medium text-slate-300">${selectedTier.charAt(0).toUpperCase() + selectedTier.slice(1)}</span> limit: ${
                  SUBSCRIPTION_LIMITS[selectedTier] === null ? 'Unlimited' : SUBSCRIPTION_LIMITS[selectedTier]
                } models`}
          </p>
        </div>
      )}
    </div>
  );
}

const PROVIDER_TEMPLATES = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    models: [{ id: 'gpt-4o', name: 'GPT-4o', enabled: true }, { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', enabled: true }]
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama',
    defaultBaseUrl: 'http://localhost:11434/v1',
    models: [{ id: 'qwen2.5-coder:latest', name: 'Qwen 2.5 Coder', enabled: true }]
  }
};

// ============================================================
// upsertServerProvider helper (shared from App.jsx)
// ============================================================

function upsertServerProvider(previous, connection) {
  const existing = previous.find((provider) =>
    provider.serverConnectionId === connection.id || provider.typeId === connection.provider
  );
  const retained = previous.filter((provider) =>
    provider.serverConnectionId !== connection.id && provider.typeId !== connection.provider
  );
  return [...retained, {
    ...(existing || {}),
    id: existing?.id || connection.id,
    workspaceId: connection.workspaceId,
    serverConnectionId: connection.id,
    typeId: connection.provider,
    name: connection.displayName,
    baseUrl: connection.baseUrl || PROVIDER_TEMPLATES[connection.provider]?.defaultBaseUrl || '',
    organizationId: connection.organizationId || null,
    encryptedKey: null,
    maskedKey: connection.credentialExpiresAt ? 'Temporary session · 24h sliding expiry' : 'Reconnect required',
    enabled: connection.status === 'connected',
    status: connection.status,
    lastTestedAt: connection.lastValidatedAt || null,
    lastLatencyMs: existing?.lastLatencyMs || null,
    lastError: null,
    models: existing?.models || (PROVIDER_TEMPLATES[connection.provider]?.models || []).map((model) => ({ ...model, enabled: true }))
  }];
}