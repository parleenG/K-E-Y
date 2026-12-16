import React, { useState, useEffect, useRef, useMemo, useCallback, Component, lazy, Suspense } from 'react';
import './orchestrator-polish.css';
import './my-builds-polish.css';
import './app-shell-polish.css';
import './workspace-management-polish.css';
import './integrations-workspace.css';
const HelpCenter = lazy(() => import('./HelpCenter.jsx'));
import { parseArtifactCodeBlocks, mergeBuildSourceFiles } from './lib/build-artifacts.js';
import { createZipBlob } from './lib/zip.js';
import { selectRelevantProjectMemories } from './lib/project-memory-context.js';
import { getOrchestrationAttachmentError, growComposerTextarea, MAX_ORCHESTRATION_FILES, MAX_ORCHESTRATION_TOTAL_BYTES } from './lib/orchestration-attachments.js';
import { buildUsageLedgerRows, usageRowsToCsv } from './lib/usage-ledger.js';
import { buildProviderTelemetry, selectProviderRoute, buildFallbackRoutes } from './lib/provider-routing.js';
import { createDictationSession, speakText, stopSpeaking } from './lib/voice.js';
import {
  Command,
  Folder,
  Bot,
  Server,
  Database,
  Activity,
  TrendingUp,
  Network,
  Settings,
  Plus,
  Send,
  Paperclip,
  X,
  Check,
  AlertCircle,
  Shield,
  ShieldCheck,
  Key,
  Search,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  Sliders,
  Sparkles,
  Copy,
  Trash2,
  RefreshCw,
  FileText,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  History,
  ArrowUpRight,
  UserCheck,
  Lock,
  LogOut,
  Box,
  Play,
  Code2,
  Eye,
  Download,
  Smartphone,
  Tablet,
  Monitor,
  Info,
  Square,
  Pause,
  Scale,
  Github,
  Users,
  Mic,
  Volume2,
  VolumeX,
  CircleHelp
} from 'lucide-react';
import { useToast } from './context/ToastContext.jsx';
import { CitationRenderer } from './components/results/CitationRenderer.jsx';
import { clearWorkspaceSnapshot, sanitizeProviderSnapshot } from './lib/workspace-snapshot.js';

// ============================================================================
// 1. ERROR BOUNDARY
// ============================================================================

class KEYErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected UI runtime error occurred.'
    };
  }

  componentDidCatch(error, info) {
    console.error('[KEYErrorBoundary]', error, info?.componentStack);
  }

  handleReload = () => window.location.reload();

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-key-canvas text-key-ink flex items-center justify-center p-4">
          <section className="w-full max-w-sm rounded-xl border border-key-border bg-white p-4 shadow-sm" role="alert">
            <h1 className="text-sm font-semibold">Workspace temporarily unavailable</h1>
            <p className="mt-2 text-xs text-key-muted">A component failed to render. Your saved workspace data has not been cleared.</p>
            <p className="mt-2 break-words font-mono text-[11px] text-rose-700">{this.state.errorMessage}</p>
            <button type="button" onClick={this.handleReload} className="mt-4 w-full rounded-lg bg-key-primary px-3 py-2 text-xs font-medium text-white">Reload K.E.Y</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// 2. SERVER-SIDE PROVIDER SESSION HELPERS
// ============================================================================

async function readProviderApiResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = data?.error?.code || 'PROVIDER_REQUEST_FAILED';
    const safeMessages = {
      CREDENTIAL_BROKER_UNAVAILABLE: 'The provider credential service is unavailable. Check the API credential-store configuration.',
      DATABASE_UNAVAILABLE: 'K.E.Y. cannot reach its database. Check the API database connection.',
      PROVIDER_AUTHENTICATION_FAILED: 'The provider rejected this API key. Check the key and its account permissions.',
      PROVIDER_RATE_LIMITED: 'The provider is rate-limiting requests. Wait briefly and retry.',
      PROVIDER_UPSTREAM_ERROR: 'The provider service is temporarily unavailable. Retry in a moment.',
      PROVIDER_MODEL_DISCOVERY_FAILED: 'The provider could not return its model catalogue. Verify the provider account and retry.',
      UNSUPPORTED_PROVIDER: 'This provider is not currently supported by K.E.Y.'
    };
    const message = safeMessages[code] || data?.error?.message || `Provider connection request failed (HTTP ${response.status}).`;
    const error = new Error(message);
    error.code = code;
    error.data = data;
    throw error;
  }
  return data;
}

function mapServerProvider(connection, existing = null) {
  const template = PROVIDER_TEMPLATES[connection.provider];
  return {
    ...(existing || {}),
    id: existing?.id || connection.id,
    workspaceId: connection.workspaceId,
    serverConnectionId: connection.id,
    typeId: connection.provider,
    name: connection.displayName,
    baseUrl: connection.baseUrl || template?.defaultBaseUrl || '',
    organizationId: connection.organizationId || null,
    encryptedKey: null,
    maskedKey: connection.credentialExpiresAt ? 'Temporary session · 24h sliding expiry' : 'Reconnect required',
    enabled: connection.status === 'connected',
    status: connection.status,
    lastTestedAt: connection.lastValidatedAt || null,
    lastLatencyMs: existing?.lastLatencyMs || null,
    lastError: null,
    models: existing?.models || (template?.models || []).map((model) => ({ ...model, enabled: true }))
  };
}

function upsertServerProvider(previous, connection) {
  const existing = previous.find((provider) =>
    provider.serverConnectionId === connection.id || provider.typeId === connection.provider
  );
  const retained = previous.filter((provider) =>
    provider.serverConnectionId !== connection.id && provider.typeId !== connection.provider
  );
  return [...retained, mapServerProvider(connection, existing)];
}

const SERVER_MANAGED_PROVIDER_IDS = new Set([
  'openai', 'anthropic', 'gemini', 'deepseek', 'groq', 'mistral', 'openrouter', 'xai', 'perplexity'
]);

function normalizeStoredProviders(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((provider) => provider && typeof provider === 'object' && !Array.isArray(provider))
    .map((provider) => {
    if (!SERVER_MANAGED_PROVIDER_IDS.has(provider.typeId)) return provider;
    return {
      ...provider,
      enabled: false,
      status: 'needs_reconnect',
      credentialExpiresAt: null,
      lastTestedAt: null,
      maskedKey: provider.serverConnectionId
        ? 'Checking server credential session…'
        : 'Not connected · add API key',
      encryptedKey: provider.encryptedKey || null
    };
  });
}

function reconcileServerProviders(previous, connections) {
  const retained = previous.filter((provider) =>
    !provider.serverConnectionId && !SERVER_MANAGED_PROVIDER_IDS.has(provider.typeId)
  );
  return (Array.isArray(connections) ? connections : []).reduce((next, connection) => {
    const existing = previous.find((provider) =>
      provider.serverConnectionId === connection.id || provider.typeId === connection.provider
    );
    const withoutCurrent = next.filter((provider) =>
      provider.serverConnectionId !== connection.id && provider.typeId !== connection.provider
    );
    return [...withoutCurrent, mapServerProvider(connection, existing)];
  }, retained);
}

const ProviderAdapter = Object.freeze({
  async testConnection(provider) {
    if (!provider?.serverConnectionId || !provider?.workspaceId) {
      throw new Error('Connect this provider through the authenticated K.E.Y. provider session first.');
    }
    const startedAt = Date.now();
    const data = await readProviderApiResponse(await fetch(
      `/api/v1/providers/${encodeURIComponent(provider.serverConnectionId)}/validate`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: provider.workspaceId })
      }
    ));
    return { connection: data.connection, latencyMs: data.latencyMs ?? Date.now() - startedAt };
  },

  async discoverModels(provider) {
    if (!provider?.serverConnectionId || !provider?.workspaceId) {
      throw new Error('Connect this provider through the authenticated K.E.Y. provider session first.');
    }
    const data = await readProviderApiResponse(await fetch(
      `/api/v1/providers/${encodeURIComponent(provider.serverConnectionId)}/models?workspaceId=${encodeURIComponent(provider.workspaceId)}`,
      { credentials: 'include' }
    ));
    const existing = provider.models || [];
    return (data.models || []).map((model) => ({
      ...(existing.find((item) => item.id === model.id) || {}),
      ...model,
      name: model.name || model.id,
      tier: existing.find((item) => item.id === model.id)?.tier || 'balanced',
      capabilities: existing.find((item) => item.id === model.id)?.capabilities || ['reasoning', 'analysis'],
      enabled: existing.find((item) => item.id === model.id)?.enabled !== false,
    }));
  },

  async generateCompletion({ provider, model, systemPrompt = '', userPrompt, jsonMode = false, signal }) {
    if (!provider?.serverConnectionId || !provider?.workspaceId) {
      throw new Error('The selected model does not have an active K.E.Y. provider session.');
    }
    const response = await fetch(
      `/api/v1/providers/${encodeURIComponent(provider.serverConnectionId)}/chat`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: provider.workspaceId,
          modelId: model?.id,
          systemPrompt,
          userPrompt,
          jsonMode
        }),
        signal
      }
    );
    return readProviderApiResponse(response);
  }
});

// ============================================================================
// 3. PROVIDER & INTEGRATION CATALOG + DEFAULT STATE SEEDS
// ============================================================================

const PROVIDER_TEMPLATES = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'gemini-generate',
    docsUrl: 'https://ai.google.dev/gemini-api/docs',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'Multimodal reasoning and fast orchestration models. Connect with your own Google AI API key.',
    models: [
      {
        id: 'gemini-3-flash-preview',
        name: 'Gemini 3 Flash Preview',
        tier: 'balanced',
        capabilities: ['planning', 'reasoning', 'coding', 'synthesis', 'verification', 'analysis'],
        contextWindow: 1048576,
      },
      {
        id: 'gemini-2.5-pro',
        name: 'Gemini 2.5 Pro',
        tier: 'frontier',
        capabilities: ['architecture', 'reasoning', 'coding', 'verification', 'synthesis'],
        contextWindow: 2097152,
      },
      {
        id: 'gemini-2.5-flash-lite',
        name: 'Gemini 2.5 Flash-Lite',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'summarization', 'extraction'],
        contextWindow: 1048576,
      }
    ]
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://platform.openai.com/docs',
    defaultBaseUrl: 'https://api.openai.com/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'GPT-4o, o3-mini, and GPT-4.1 reasoning and execution models.',
    models: [
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        tier: 'frontier',
        capabilities: ['planning', 'architecture', 'reasoning', 'coding', 'synthesis', 'verification'],
        contextWindow: 128000,
      },
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'summarization', 'coding', 'analysis'],
        contextWindow: 128000,
      },
      {
        id: 'o3-mini',
        name: 'o3-mini',
        tier: 'frontier',
        capabilities: ['reasoning', 'architecture', 'coding', 'verification'],
        contextWindow: 200000,
      }
    ]
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'anthropic-messages',
    docsUrl: 'https://docs.anthropic.com',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: false,
    description: 'Claude Sonnet & Haiku models with direct browser CORS header support.',
    models: [
      {
        id: 'claude-3-7-sonnet-latest',
        name: 'Claude 3.7 Sonnet',
        tier: 'frontier',
        capabilities: ['architecture', 'coding', 'reasoning', 'synthesis', 'verification'],
        contextWindow: 200000,
      },
      {
        id: 'claude-3-5-haiku-latest',
        name: 'Claude 3.5 Haiku',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'summarization', 'coding'],
        contextWindow: 200000,
      }
    ]
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://api-docs.deepseek.com',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'DeepSeek-V3 and DeepSeek-R1 high-efficiency reasoning and code engines.',
    models: [
      {
        id: 'deepseek-chat',
        name: 'DeepSeek V3',
        tier: 'balanced',
        capabilities: ['coding', 'reasoning', 'analysis', 'synthesis', 'summarization'],
        contextWindow: 64000,
      },
      {
        id: 'deepseek-reasoner',
        name: 'DeepSeek R1',
        tier: 'frontier',
        capabilities: ['architecture', 'reasoning', 'verification', 'coding'],
        contextWindow: 64000,
      }
    ]
  },
  groq: {
    id: 'groq',
    name: 'Groq LPU',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://console.groq.com/docs',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'Ultra-low-latency LPU inference for rapid sub-tasks and formatting.',
    models: [
      {
        id: 'llama-3.3-70b-versatile',
        name: 'Llama 3.3 70B',
        tier: 'balanced',
        capabilities: ['reasoning', 'coding', 'analysis', 'summarization', 'formatting'],
        contextWindow: 128000,
      },
      {
        id: 'llama-3.1-8b-instant',
        name: 'Llama 3.1 8B Instant',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'extraction', 'summarization'],
        contextWindow: 128000,
      }
    ]
  },
  xai: {
    id: 'xai',
    name: 'xAI (Grok)',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://docs.x.ai',
    defaultBaseUrl: 'https://api.x.ai/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'Grok reasoning and long-context models via OpenAI-compatible REST API.',
    models: [
      {
        id: 'grok-2-latest',
        name: 'Grok 2',
        tier: 'frontier',
        capabilities: ['reasoning', 'coding', 'analysis', 'synthesis'],
        contextWindow: 131072,
      }
    ]
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://docs.mistral.ai',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'Mistral Large, Codestral, and Small models hosted in Europe.',
    models: [
      {
        id: 'mistral-large-latest',
        name: 'Mistral Large',
        tier: 'frontier',
        capabilities: ['architecture', 'coding', 'reasoning', 'synthesis'],
        contextWindow: 128000,
      },
      {
        id: 'mistral-small-latest',
        name: 'Mistral Small',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'summarization'],
        contextWindow: 128000,
      }
    ]
  },
  perplexity: {
    id: 'perplexity',
    name: 'Perplexity Gateway',
    type: 'cloud',
    category: 'research_service',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://docs.perplexity.ai',
    defaultBaseUrl: 'https://api.perplexity.ai',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'OpenAI-compatible model gateway with live account-available model discovery.',
    // Gateway model availability is account-specific; require live discovery.
    models: []
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    type: 'cloud',
    category: 'model_provider',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://openrouter.ai/docs',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    supportsZeroKeyRuntime: false,
    supportsDiscovery: true,
    description: 'Unified multi-model gateway across 200+ upstream AI providers.',
    models: [
      {
        id: 'anthropic/claude-3.7-sonnet',
        name: 'Claude 3.7 Sonnet (OpenRouter)',
        tier: 'frontier',
        capabilities: ['architecture', 'coding', 'reasoning', 'synthesis'],
        contextWindow: 200000,
      },
      {
        id: 'openai/gpt-4o-mini',
        name: 'GPT-4o Mini (OpenRouter)',
        tier: 'fast',
        capabilities: ['classification', 'formatting', 'summarization'],
        contextWindow: 128000,
      }
    ]
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama',
    type: 'local',
    category: 'local_model',
    authType: 'none_or_token',
    protocol: 'openai-compatible',
    docsUrl: 'https://github.com/ollama/ollama/blob/main/docs/openai.md',
    defaultBaseUrl: 'http://localhost:11434/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: true,
    description: 'Local open-weight models running on your machine via Ollama.',
    models: [
      {
        id: 'qwen2.5-coder:latest',
        name: 'Qwen 2.5 Coder (Ollama)',
        tier: 'balanced',
        capabilities: ['coding', 'reasoning', 'analysis', 'formatting'],
        contextWindow: 32768,
      },
      {
        id: 'llama3.2:latest',
        name: 'Llama 3.2 (Ollama)',
        tier: 'fast',
        capabilities: ['classification', 'summarization', 'formatting'],
        contextWindow: 32768,
      }
    ]
  },
  lmstudio: {
    id: 'lmstudio',
    name: 'LM Studio',
    type: 'local',
    category: 'local_model',
    authType: 'none_or_token',
    protocol: 'openai-compatible',
    docsUrl: 'https://lmstudio.ai/docs/api',
    defaultBaseUrl: 'http://localhost:1234/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: true,
    description: 'Desktop local LLM inference server with automatic GGUF/MLX model discovery.',
    models: [
      {
        id: 'local-model',
        name: 'LM Studio Loaded Model',
        tier: 'balanced',
        capabilities: ['reasoning', 'coding', 'analysis', 'summarization'],
        contextWindow: 32768,
      }
    ]
  },
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code CLI',
    type: 'agent_runtime',
    category: 'coding_agent',
    authType: 'local_cli',
    protocol: 'local-cli-bridge',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code',
    defaultBaseUrl: 'http://localhost:8788/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: false,
    description: 'External terminal coding agent runtime. Requires local CLI bridge & Anthropic auth.',
    models: [
      {
        id: 'claude-code-agent',
        name: 'Claude Code Local Bridge',
        tier: 'frontier',
        capabilities: ['coding', 'architecture', 'verification'],
        contextWindow: 200000,
      }
    ]
  },
  'openai-codex': {
    id: 'openai-codex',
    name: 'OpenAI Codex CLI',
    type: 'agent_runtime',
    category: 'coding_agent',
    authType: 'local_cli',
    protocol: 'local-cli-bridge',
    docsUrl: 'https://github.com/openai/codex',
    defaultBaseUrl: 'http://localhost:8789/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: false,
    description: 'Local sandboxed coding agent runtime bridged over OpenAI-compatible adapter.',
    models: [
      {
        id: 'codex-cli-agent',
        name: 'Codex CLI Bridge',
        tier: 'frontier',
        capabilities: ['coding', 'architecture', 'verification'],
        contextWindow: 200000,
      }
    ]
  },
  langgraph: {
    id: 'langgraph',
    name: 'LangGraph Server',
    type: 'agent_runtime',
    category: 'agent_platform',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://langchain-ai.github.io/langgraph/',
    defaultBaseUrl: 'http://localhost:8123/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: false,
    description: 'Stateful graph-based external agent deployment endpoint.',
    models: [
      {
        id: 'langgraph-agent',
        name: 'LangGraph Deployed Graph',
        tier: 'frontier',
        capabilities: ['reasoning', 'analysis', 'planning'],
        contextWindow: 128000,
      }
    ]
  },
  crewai: {
    id: 'crewai',
    name: 'CrewAI Bridge',
    type: 'agent_runtime',
    category: 'agent_platform',
    authType: 'api_key',
    protocol: 'openai-compatible',
    docsUrl: 'https://docs.crewai.com',
    defaultBaseUrl: 'http://localhost:8090/v1',
    supportsZeroKeyRuntime: true,
    supportsDiscovery: false,
    description: 'Multi-agent crew execution endpoint exposed via compatible API adapter.',
    models: [
      {
        id: 'crewai-crew',
        name: 'CrewAI Workflow Endpoint',
        tier: 'balanced',
        capabilities: ['analysis', 'synthesis', 'planning'],
        contextWindow: 128000,
      }
    ]
  }
};

const DEFAULT_PROJECTS = [
  {
    id: 'proj-default',
    name: 'Core Platform Workspace',
    description: 'Default multi-agent engineering, research, and system architecture workspace.',
    createdAt: new Date().toISOString()
  }
];

const DEFAULT_PROVIDERS = [];

const DEFAULT_AGENTS = [
  {
    id: 'agent-planner',
    name: 'Task Architect',
    role: 'planner',
    runtimeType: 'native',
    description: 'Decomposes objectives into minimal, dependency-ordered execution DAGs.',
    capabilities: ['planning', 'architecture', 'reasoning'],
    preferredProviderId: 'auto',
    preferredModelId: 'auto',
    enabled: true,
    systemPrompt:
      'You are the KEY Task Architect. Decompose objectives into clean, non-overlapping DAG sub-tasks with clear dependencies and capabilities.'
  },
  {
    id: 'agent-researcher',
    name: 'Domain Analyst',
    role: 'researcher',
    runtimeType: 'native',
    description: 'Investigates requirements, edge cases, constraints, and technical trade-offs.',
    capabilities: ['analysis', 'reasoning', 'summarization'],
    preferredProviderId: 'auto',
    preferredModelId: 'auto',
    enabled: true,
    systemPrompt:
      'You are the KEY Domain Analyst. Provide structured, evidence-backed technical analysis, edge cases, and architectural constraints.'
  },
  {
    id: 'agent-engineer',
    name: 'Systems Engineer',
    role: 'engineer',
    runtimeType: 'native',
    description: 'Produces production code, schemas, API contracts, and implementation artifacts.',
    capabilities: ['coding', 'architecture', 'reasoning'],
    preferredProviderId: 'auto',
    preferredModelId: 'auto',
    enabled: true,
    systemPrompt:
      'You are the KEY Systems Engineer. Write clean, secure, production-ready code, APIs, and technical specifications. When asked to build a web app, calculator, widget, or interactive UI, ALWAYS include a complete, self-contained runnable single-file HTML document (with embedded <style> and <script> inside ```html ... ```) so it can be rendered immediately in a sandboxed preview.'
  },
  {
    id: 'agent-verifier',
    name: 'Quality Verifier',
    role: 'verifier',
    runtimeType: 'native',
    description: 'Audits outputs against acceptance criteria, security policies, and edge cases.',
    capabilities: ['verification', 'reasoning', 'analysis'],
    preferredProviderId: 'auto',
    preferredModelId: 'auto',
    enabled: true,
    systemPrompt:
      'You are the KEY Quality Verifier. Rigorously inspect upstream outputs for correctness, security flaws, and missing requirements.'
  },
  {
    id: 'agent-synthesizer',
    name: 'Supervisor Synthesizer',
    role: 'synthesizer',
    runtimeType: 'native',
    description: 'Combines verified sub-task deliverables into one coherent executive output.',
    capabilities: ['synthesis', 'summarization', 'formatting'],
    preferredProviderId: 'auto',
    preferredModelId: 'auto',
    enabled: true,
    systemPrompt:
      'You are the KEY Supervisor Synthesizer. Combine verified specialist outputs into a cohesive, clear, well-structured final deliverable. If the user asked to build an application, calculator, or interactive tool, preserve the complete, self-contained runnable ```html ... ``` code block intact in your final response so KEY OS can render the live preview.'
  }
];

// ============================================================================
// 3.5 SANDBOX HTML SANITIZER & RUNNABLE ARTIFACT COMPILER
// ============================================================================

function sanitizeSandboxHtml(rawHtml) {
  let html = String(rawHtml || '');
  html = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
    .replace(/<(object|embed|applet)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(object|embed|applet)\b[^>]*\/?>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<iframe\b[^>]*\/?>/gi, '');

  html = html.replace(
    /\b(href|src|action|formaction)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi,
    '$1=$2#$2'
  );

  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com https://unpkg.com; style-src 'unsafe-inline' https://cdn.tailwindcss.com; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; connect-src 'none';">`;

  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (match) => `${match}\n  ${cspMeta}`);
  } else {
    html = `<!DOCTYPE html><html><head>${cspMeta}</head><body>${html}</body></html>`;
  }
  return html;
}

function isDirectResponseIntent(text, { attachments = [], buildUpdate = false } = {}) {
  const value = String(text || '').trim();
  if (!value || buildUpdate || isBuildIntentObjective(value)) return false;
  if (value.length > 1400 || attachments.length > 2) return false;
  const complexIntent = /\b(build|create an app|develop|implement|codebase|website|web app|application|multi[- ]?agent|orchestrat|architect|architecture|system design|debug|refactor|audit|research|thoroughly|comprehensively|deep research|comprehensive|compare in detail|step[- ]by[- ]step plan|roadmap|migration|integrat|deploy|production|analy[sz]e|investigat|write a full|generate a project|design a system|workflow|automate)\b/i;
  if (complexIntent.test(value)) return false;
  return true;
}

function isBuildIntentObjective(text) {
  return /\b(build|create|make|develop|generate|code)\b.*\b(app|calculator|game|dashboard|website|web|tool|widget|form|tracker|timer|todo|converter|page|ui|interface|component)\b/i.test(
    text || ''
  );
}

function extractRunnableBuildArtifact({ objective, runId, projectId, markdownText, taskOutputs = [] }) {
  const combinedSources = [markdownText || '', ...taskOutputs].join('\n\n');
  const { blocks, sourceFiles } = parseArtifactCodeBlocks(combinedSources);
  let htmlDoc = '';
  let language = 'html';

  const fullHtmlBlock = blocks.find(
    (block) => (block.lang === 'html' || block.lang === 'htm')
      && (block.filePath === 'index.html' || /<!doctype html|<html|<body|<script/i.test(block.code))
  );
  const jsxBlock = blocks.find(
    (block) => ['jsx', 'tsx', 'react', 'javascript', 'js'].includes(block.lang)
      && (/export\s+default\s+function/i.test(block.code) || /ReactDOM|useState|return\s*\(/i.test(block.code))
  );

  if (fullHtmlBlock) {
    htmlDoc = /<!doctype html|<html/i.test(fullHtmlBlock.code)
      ? fullHtmlBlock.code
      : [
          '<!DOCTYPE html>',
          '<html lang="en">',
          '<head>',
          '  <meta charset="UTF-8" />',
          '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
          '  <script src="https://cdn.tailwindcss.com"></script>',
          '</head>',
          '<body class="bg-slate-50 text-slate-900 min-h-screen">',
          fullHtmlBlock.code,
          '</body>',
          '</html>'
        ].join('\n');
  } else if (jsxBlock) {
    language = 'react';
    const sanitizedJsx = jsxBlock.code
      .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g, '')
      .replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)/g, 'function $1')
      .replace(/export\s+default\s+/g, 'const App = ');
    const componentMatch = sanitizedJsx.match(/function\s+([A-Z][A-Za-z0-9_]*)\s*\(/);
    const rootCompName = componentMatch ? componentMatch[1] : 'App';
    htmlDoc = [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      '  <script src="https://cdn.tailwindcss.com"></script>',
      '  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>',
      '  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>',
      '  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>',
      '</head>',
      '<body class="bg-slate-50 text-slate-900 min-h-screen">',
      '  <div id="root"></div>',
      '  <script type="text/babel">',
      '    const { useState, useEffect, useMemo, useRef, useCallback } = React;',
      '    ' + sanitizedJsx,
      '    const RootComponent = typeof ' + rootCompName + ' !== "undefined" ? ' + rootCompName + ' : App;',
      '    ReactDOM.createRoot(document.getElementById("root")).render(<RootComponent />);',
      '  </script>',
      '</body>',
      '</html>'
    ].join('\n');
  } else {
    const htmlPart = blocks.find((block) => block.lang === 'html' || block.lang === 'htm')?.code || '';
    const cssPart = blocks.find((block) => block.lang === 'css')?.code || '';
    const jsPart = blocks.find((block) => block.lang === 'js' || block.lang === 'javascript')?.code || '';
    if (htmlPart || (cssPart && jsPart)) {
      htmlDoc = [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        '  <script src="https://cdn.tailwindcss.com"></script>',
        '  <style>' + cssPart + '</style>',
        '</head>',
        '<body class="bg-slate-50 text-slate-900 min-h-screen">',
        '  ' + (htmlPart || '<div id="app"></div>'),
        '  <script>' + jsPart + '</script>',
        '</body>',
        '</html>'
      ].join('\n');
    }
  }

  if (!htmlDoc) return null;

  const cleanTitle = (objective || 'Generated Application')
    .replace(/^(please\s+)?(build|create|make|develop|generate)\s+(a|an|me\s+a|me\s+an)?\s*/i, '')
    .trim();
  const title = cleanTitle
    ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1, 58)
    : 'Orchestrated Web App';

  return {
    id: 'build-' + Date.now().toString(36),
    runId,
    projectId,
    title,
    objective,
    language: sourceFiles.length ? 'multi-file' : language,
    htmlDoc: sanitizeSandboxHtml(htmlDoc),
    sourceFiles,
    createdAt: new Date().toISOString()
  };
}

function ProviderBrandLogo({ typeId, size = 'md' }) {
  // Local SVG assets from the Simple Icons catalogue (CC0). Brands without a verified mark use a neutral monogram.
  const brand = {
    anthropic: ['anthropic.svg', 'Anthropic'], 'claude-code': ['claudecode.svg', 'Claude Code'],
    gemini: ['googlegemini.svg', 'Google Gemini'], 'gemini-cli': ['googlegemini.svg', 'Gemini CLI'],
    deepseek: ['deepseek.svg', 'DeepSeek'], xai: ['x.svg', 'xAI'],
    mistral: ['mistralai.svg', 'Mistral AI'], perplexity: ['perplexity.svg', 'Perplexity'],
    openrouter: ['openrouter.svg', 'OpenRouter'], ollama: ['ollama.svg', 'Ollama'],
    lmstudio: ['lmstudio.svg', 'LM Studio'], langgraph: ['langchain.svg', 'LangGraph'],
    crewai: ['crewai.svg', 'CrewAI']
  }[typeId];
  const label = brand?.[1] || ({ openai: 'OpenAI', 'openai-codex': 'Codex', groq: 'Groq' }[typeId] || String(typeId || 'AI'));
  const dims = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-10 w-10';
  return <div className={`flex ${dims} shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-2`} title={label}>
    {brand ? <img src={`/brands/${brand[0]}`} alt={`${label} logo`} loading="lazy" className="h-full w-full object-contain" /> : <span className="text-[10px] font-bold tracking-tight text-slate-600">{label.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span>}
  </div>;
}
// ============================================================================
// 5. SHARED UI PRIMITIVES
// ============================================================================

function useDialogKeyboard(isOpen, onClose) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);

  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const previousFocus = document.activeElement;
    const panel = dialogRef.current;
    const getFocusable = () => panel?.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) || [];
    const first = panel?.querySelector('[autofocus]') || getFocusable()[0];
    (first || panel)?.focus?.();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      const firstItem = focusable[0];
      const lastItem = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === firstItem || document.activeElement === panel)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (document.activeElement === lastItem || document.activeElement === panel)) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isOpen]);

  return dialogRef;
}

function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200/80">
      <div className="min-w-0">
        <h1 className="key-page-title">{title}</h1>
        {subtitle && <p className="key-supporting mt-1">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

function RunStatusBadge({ status }) {
  const styles = {
    queued: 'bg-slate-100 text-slate-700 border-slate-200',
    planning: 'bg-blue-50 text-blue-700 border-blue-200',
    running: 'bg-blue-50 text-blue-700 border-blue-200',
    verifying: 'bg-amber-50 text-amber-700 border-amber-200',
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    failed: 'bg-rose-50 text-rose-700 border-rose-200',
    cancelled: 'bg-amber-50 text-amber-700 border-amber-200'
  };
  return (
    <span
      data-run-status={status}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10.5px] font-medium capitalize ${
        styles[status] || 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          status === 'completed'
            ? 'bg-emerald-500'
            : status === 'failed'
              ? 'bg-rose-500'
              : status === 'cancelled'
                ? 'bg-amber-500'
                : 'bg-blue-500 animate-pulse'
        }`}
      />
      <span>{status}</span>
    </span>
  );
}

function TaskStatusBadge({ status }) {
  const styles = {
    pending: 'bg-slate-100 text-slate-600',
    running: 'bg-blue-100 text-blue-700',
    completed: 'bg-emerald-100 text-emerald-700',
    failed: 'bg-rose-100 text-rose-700',
    cancelled: 'bg-amber-100 text-amber-700',
    blocked: 'bg-amber-100 text-amber-700'
  };
  return (
    <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium capitalize ${styles[status] || styles.pending}`}>
      {status}
    </span>
  );
}

function CodeBlock({ language, code }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="my-2.5 rounded-xl border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden max-w-full">
      <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[10.5px] text-slate-400">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 text-[11.5px] font-mono overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function RichMarkdownRenderer({ content }) {
  if (!content) return null;
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-[13.5px] text-slate-800 leading-relaxed break-words">
      {segments.map((seg, idx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3);
          const firstNl = inner.indexOf('\n');
          const lang = firstNl > -1 ? inner.slice(0, firstNl).trim() : '';
          const code = firstNl > -1 ? inner.slice(firstNl + 1) : inner;
          return <CodeBlock key={idx} language={lang} code={code} />;
        }

        const lines = seg.split('\n');
        return (
          <div key={idx} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return null;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="text-[13.5px] font-semibold text-slate-900 pt-1.5">
                    {trimmed.slice(4)}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="text-[15px] font-semibold text-slate-900 pt-2 border-b border-slate-100 pb-1">
                    {trimmed.slice(3)}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={lIdx} className="text-[17px] font-bold text-slate-900 pt-2">
                    {trimmed.slice(2)}
                  </h2>
                );
              }
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="text-blue-600 mt-1.5 w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                    <span>{renderInlineFormatting(trimmed.slice(2))}</span>
                  </div>
                );
              }
              return <p key={lIdx}>{renderInlineFormatting(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

function renderInlineFormatting(text) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[12px]">
          {p.slice(1, -1)}
        </code>
      );
    }
    if (p.startsWith('**') && p.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {p.slice(2, -2)}
        </strong>
      );
    }
    return p;
  });
}

// ============================================================================
// 6. ORCHESTRATOR WORKSPACE
// ============================================================================

function OrchestratorWorkspace({
  activeProject,
  runs,
  builds,
  onOpenBuild,
  buildUpdateTarget,
  onSubmitObjective,
  onCancelRun,
  onPauseRun,
  onResumeRun,
  onRetryRun,
  routingStrategy,
  setRoutingStrategy,
  projectMemoriesCount,
  eligibleModelCount,
  sessionTokensTotal,
  onInspectTask,
  onOpenVault
}) {
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [routingPopoverOpen, setRoutingPopoverOpen] = useState(false);
  const [expandedTimelineIds, setExpandedTimelineIds] = useState({});
  const [dictating, setDictating] = useState(false);
  const [localRecording, setLocalRecording] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [speakingRunId, setSpeakingRunId] = useState(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const fileInputRef = useRef(null);
  const composerInputRef = useRef(null);
  const bottomRef = useRef(null);

  const orderedRuns = useMemo(() => [...runs].reverse(), [runs]);
  const activeRunToStop = runs.find((run) => ['planning', 'queued', 'running', 'waiting_approval', 'verifying'].includes(run.status));
  const isBusy = Boolean(activeRunToStop);
  const draftTokens = useMemo(() => {
    const attachChars = attachments.reduce((sum, a) => sum + (a.content?.length || 0), 0);
    return Math.ceil((prompt.length + attachChars) / 4);
  }, [prompt, attachments]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [orderedRuns.length, isBusy]);

  useEffect(() => {
    growComposerTextarea(composerInputRef.current);
  }, [prompt]);

  useEffect(() => () => {
    try { recognitionRef.current?.stop(); } catch { /* recognition may already have ended */ }
    try { mediaRecorderRef.current?.stop(); } catch { /* recorder may already have stopped */ }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    audioRef.current?.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    stopSpeaking();
  }, []);

  const toggleDictation = () => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* ignore an already stopped session */ }
      recognitionRef.current = null;
      setDictating(false);
      setVoiceStatus('');
      return;
    }
    const recognition = createDictationSession({
      language: typeof navigator !== 'undefined' ? (navigator.language || 'en-IN') : 'en-IN',
      onTranscript: ({ finalText }) => {
        if (finalText) setPrompt((current) => `${current}${current && !/\\s$/.test(current) ? ' ' : ''}${finalText}`);
      },
      onError: (error) => setVoiceStatus(error === 'not-allowed' ? 'Microphone permission was denied.' : `Voice input unavailable (${error}).`),
      onEnd: () => { recognitionRef.current = null; setDictating(false); }
    });
    if (!recognition) { setVoiceStatus('Speech recognition is not supported in this browser.'); return; }
    recognitionRef.current = recognition;
    setDictating(true);
    setVoiceStatus('Listening… speak your objective.');
    try { recognition.start(); } catch { recognitionRef.current = null; setDictating(false); setVoiceStatus('Could not start microphone input.'); }
  };

  const toggleLocalRecording = async () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      setLocalRecording(false);
      setVoiceStatus('Transcribing locally…');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceStatus('Local recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordedChunksRef.current = [];
      const preferredType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = preferredType ? new MediaRecorder(stream, { mimeType: preferredType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data?.size) recordedChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        recordedChunksRef.current = [];
        if (!blob.size) { setVoiceStatus('No audio was recorded.'); return; }
        try {
          const response = await fetch('/api/v1/voice/transcriptions', {
            method: 'POST', credentials: 'include',
            headers: { 'Content-Type': blob.type || 'audio/webm' },
            body: blob
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data?.error?.message || 'Local transcription service is unavailable.');
          const transcript = String(data.transcript || '').trim();
          if (!transcript) throw new Error('No speech was recognized.');
          setPrompt((current) => `${current}${current && !/\\s$/.test(current) ? ' ' : ''}${transcript}`);
          setVoiceStatus(`Added local Whisper transcript${data.language ? ` · ${data.language}` : ''}. Review it before sending.`);
        } catch (error) {
          setVoiceStatus(error.message || 'Local transcription failed.');
        }
      };
      recorder.start();
      setLocalRecording(true);
      setVoiceStatus('Recording locally for Whisper. Press Local again to stop.');
    } catch (error) {
      setVoiceStatus(error?.name === 'NotAllowedError' ? 'Microphone permission was denied.' : 'Could not access the microphone.');
    }
  };

  const toggleSpeechOutput = async (run) => {
    if (speakingRunId === run.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
      stopSpeaking();
      setSpeakingRunId(null);
      return;
    }
    setSpeakingRunId(run.id);
    setVoiceStatus('Preparing spoken deliverable…');
    try {
      const response = await fetch('/api/v1/voice/speech', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: String(run.finalOutput || '').slice(0, 12000) })
      });
      if (response.ok) {
        const blob = await response.blob();
        audioUrlRef.current = URL.createObjectURL(blob);
        const audio = new Audio(audioUrlRef.current);
        audioRef.current = audio;
        audio.onended = () => {
          setSpeakingRunId(null);
          if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
          audioUrlRef.current = null;
          audioRef.current = null;
        };
        await audio.play();
        setVoiceStatus('Speaking with the configured OmniVoice service.');
        return;
      }
    } catch { /* Use the built-in browser voice if the optional OmniVoice service is unavailable. */ }
    const started = speakText(run.finalOutput, {
      language: typeof navigator !== 'undefined' ? (navigator.language || 'en-IN') : 'en-IN',
      onEnd: () => setSpeakingRunId(null)
    });
    if (started) setVoiceStatus('Using your browser voice. Configure OmniVoice for neural speech output.');
    else { setSpeakingRunId(null); setVoiceStatus('Speech output is not supported in this browser.'); }
  };

  const attachFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    const availableSlots = Math.max(0, MAX_ORCHESTRATION_FILES - attachments.length);
    let totalBytes = attachments.reduce((sum, attachment) => sum + (attachment.size || 0), 0);
    const accepted = [];
    const rejected = [];

    for (const file of files) {
      const reason = getOrchestrationAttachmentError(file);
      if (reason) { rejected.push(`${file.name}: ${reason}`); continue; }
      if (accepted.length >= availableSlots) { rejected.push(`${file.name}: up to ${MAX_ORCHESTRATION_FILES} text files can be attached.`); continue; }
      if (totalBytes + file.size > MAX_ORCHESTRATION_TOTAL_BYTES) {
        rejected.push(`${file.name}: attached text files are limited to 512 KB total.`);
        continue;
      }
      const content = await file.text().catch(() => null);
      if (typeof content !== 'string') { rejected.push(`${file.name}: the file could not be read.`); continue; }
      totalBytes += file.size;
      accepted.push({
        id: globalThis.crypto?.randomUUID?.() || `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        content
      });
    }

    if (accepted.length) setAttachments((previous) => [...previous, ...accepted].slice(0, MAX_ORCHESTRATION_FILES));
    setVoiceStatus(rejected.length ? rejected.join(' ') : accepted.length ? `${accepted.length} text file${accepted.length === 1 ? '' : 's'} attached as request context.` : '');
  };

  const handleFileAttach = (event) => {
    void attachFiles(event.target.files);
    event.target.value = '';
  };

  const handleFileDrop = (event) => {
    event.preventDefault();
    setIsDraggingFiles(false);
    if (event.dataTransfer?.files?.length) void attachFiles(event.dataTransfer.files);
  };

  const handleDispatch = (e) => {
    e?.preventDefault();
    const clean = prompt.trim();
    if (!clean || isBusy) return;
    onSubmitObjective({ objective: clean, attachments, buildId: buildUpdateTarget?.id || null });
    setPrompt('');
    setAttachments([]);
    setRoutingPopoverOpen(false);
  };

  const starterWorkflows = [
    {
      label: 'Build a scientific calculator app',
      prompt: 'Build a sleek, fully functional scientific calculator web app with keyboard support, calculation history tape, and clean responsive design.'
    },
    {
      label: 'Design resilient API architecture',
      prompt: 'Design a multi-tenant REST & SSE orchestration API with rate limiting, idempotency keys, and PostgreSQL schema migrations.'
    },
    {
      label: 'Security & BYOK threat audit',
      prompt: 'Audit a local-first AI application for SSRF, XSS, credential leakage, and session fixation vulnerabilities with concrete mitigations.'
    }
  ];

  if (orderedRuns.length === 0) {
    return (
      <div className="key-orchestrator key-orchestrator--empty flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 overflow-y-auto">
        <div className="w-full max-w-2xl space-y-6">
          <div className="key-orchestrator__intro text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{activeProject?.name || 'Core Workspace'} · {eligibleModelCount} Active Models</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
              What should KEY orchestrate?
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
              Describe a complex objective. KEY decomposes it into a verified multi-agent DAG, shares selective context, and synthesizes the deliverable.
            </p>
          </div>

          <form
            onSubmit={handleDispatch}
            onDragOver={(event) => { if (event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setIsDraggingFiles(true); } }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsDraggingFiles(false); }}
            onDrop={handleFileDrop}
            className={`key-orchestrator__composer relative bg-white/95 backdrop-blur-md shadow-sm rounded-2xl border p-3.5 space-y-3 transition focus-within:border-blue-400 ${isDraggingFiles ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200/90'}`}
          >
            {isDraggingFiles && <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border border-dashed border-blue-400 bg-blue-50/95 text-sm font-medium text-blue-800" role="status">Drop supported text files to attach</div>}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-xs text-slate-700"
                  >
                    <FileText className="w-3 h-3 text-blue-600" />
                    <span className="truncate max-w-[160px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                      className="text-slate-400 hover:text-slate-700"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <textarea
              ref={composerInputRef}
              aria-label="Describe the objective for KEY"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleDispatch();
                }
              }}
              placeholder={buildUpdateTarget ? `Describe an update for ${buildUpdateTarget.title}...` : "Give KEY an engineering, research, or architecture objective..."}
              className="w-full resize-none bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none leading-relaxed"
            />

            {voiceStatus && <p className="text-[10px] text-slate-500" role="status">{voiceStatus}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".c,.cc,.conf,.css,.csv,.go,.h,.hpp,.html,.ini,.java,.js,.jsx,.json,.jsonl,.log,.md,.mjs,.py,.rb,.rs,.sh,.sql,.svg,.toml,.ts,.tsx,.txt,.xml,.yaml,.yml,text/*,application/json"
                  onChange={handleFileAttach}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={toggleLocalRecording}
                  className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] transition ${localRecording ? 'bg-rose-50 text-rose-700' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'}`}
                  title={localRecording ? 'Stop local Whisper recording' : 'Record for local Whisper transcription'}
                  aria-label={localRecording ? 'Stop local recording' : 'Start local recording'}
                >
                  <Mic className="w-4 h-4" />
                  <span>Local</span>
                </button>
                <button
                  type="button"
                  onClick={toggleDictation}
                  className={`p-2 rounded-lg transition ${dictating ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'}`}
                  title={dictating ? 'Stop voice input' : 'Dictate objective'}
                  aria-label={dictating ? 'Stop voice input' : 'Start voice input'}
                >
                  <Mic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition"
                  title="Attach reference files"
                  aria-label="Attach text files"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-[11px]">
                  {[
                    { id: 'cost', label: 'Fast' },
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'quality', label: 'Max Quality' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRoutingStrategy(opt.id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition ${
                        routingStrategy === opt.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {projectMemoriesCount > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 text-blue-700 text-[11px] font-medium tabular-nums">
                    <Database className="w-3 h-3" />
                    {projectMemoriesCount} memory items
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">~{draftTokens} tok</span>
                {eligibleModelCount === 0 ? (
                  <button
                    type="button"
                    onClick={onOpenVault}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium"
                  >
                    Connect Key
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!prompt.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-medium transition"
                  >
                    <span>Orchestrate</span>
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </form>

          <div className="key-orchestrator__suggestions flex flex-wrap items-center justify-center gap-2">
            {starterWorkflows.map((sw, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPrompt(sw.prompt)}
                className="px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 border border-slate-200/80 text-xs text-slate-600 hover:text-slate-900 transition"
              >
                {sw.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="key-orchestrator key-orchestrator--active flex-1 flex flex-col min-h-0 min-w-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {orderedRuns.map((run) => {
            const isActiveRun = ['planning', 'queued', 'running', 'waiting_approval', 'verifying'].includes(run.status);
            const timelineOpen = expandedTimelineIds[run.id] ?? isActiveRun;
            const verifiedCount = (run.tasks || []).filter((t) => t.verified).length;

            return (
              <div key={run.id} className="space-y-3">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-slate-900 text-white px-4 py-3 text-[13.5px] leading-relaxed shadow-2xs">
                    {run.objective}
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200/80 overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      aria-expanded={timelineOpen}
                      aria-label={`${timelineOpen ? 'Collapse' : 'Expand'} task details for ${run.objective}`}
                      onClick={() =>
                        setExpandedTimelineIds((prev) => ({ ...prev, [run.id]: !timelineOpen }))
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left hover:opacity-80"
                    >
                      <RunStatusBadge status={run.status} />
                      <span className="font-medium text-slate-800 truncate">
                        {run.tasks?.length || 0} specialist tasks · {verifiedCount} verified
                      </span>
                    </button>
                    <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-slate-400 tabular-nums">
                      {isActiveRun && run.backendRunId && (
                        <button
                          type="button"
                          onClick={() => run.pausedAt ? onResumeRun(run.id) : onPauseRun(run.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 font-medium transition"
                          aria-label={run.pausedAt ? 'Resume run' : 'Pause run'}
                        >
                          {run.pausedAt ? <Play className="w-2.5 h-2.5" /> : <Pause className="w-2.5 h-2.5" />}
                          <span>{run.pausedAt ? 'Resume' : 'Pause'}</span>
                        </button>
                      )}
                      {isActiveRun && (
                        <button
                          type="button"
                          onClick={() => onCancelRun(run.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium transition"
                        >
                          <Square className="w-2.5 h-2.5 fill-current" />
                          <span>Cancel</span>
                        </button>
                      )}
                      {(run.status === 'failed' || run.status === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => onRetryRun(run.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 font-medium transition"
                        >
                          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                          <span>Retry</span>
                        </button>
                      )}
                      {run.totalTokens > 0 && (
                        <span className="font-mono">{run.totalTokens.toLocaleString()} reported tok</span>
                      )}
                      <button
                        type="button"
                        aria-expanded={timelineOpen}
                        aria-label={`${timelineOpen ? 'Collapse' : 'Expand'} task details for ${run.objective}`}
                        onClick={() =>
                          setExpandedTimelineIds((prev) => ({ ...prev, [run.id]: !timelineOpen }))
                        }
                      >
                        {timelineOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {timelineOpen && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-slate-100 space-y-1.5">
                      {(run.tasks || []).length === 0 ? (
                        <div className="text-xs text-slate-500 py-1.5 flex items-center gap-2">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                          <span>Preparing the dependency-aware task plan…</span>
                        </div>
                      ) : (
                        run.tasks.map((task) => (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => onInspectTask(task)}
                            className="w-full text-left p-2 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200/70 flex items-center justify-between gap-2 text-xs transition"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                {task.id}
                              </span>
                              <span className="font-medium text-slate-800 truncate">{task.title}</span>
                              <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
                                · {task.assignedAgentName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {task.latencyMs != null && (
                                <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                                  {task.latencyMs}ms
                                </span>
                              )}
                              <TaskStatusBadge status={task.status} />
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {run.error && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>{run.error}</div>
                  </div>
                )}
                {run.tasks && run.tasks.length > 0 && (
                  <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200/50 text-xs text-slate-600">
                    <strong>Task breakdown:</strong> {run.tasks.length} tasks · {verifiedCount} verified
                  </div>
                )}

                {run.events?.length > 0 && (
                  <section className="rounded-lg border border-slate-200 bg-white px-3 py-2.5" aria-label="Persisted execution activity">
                    <h3 className="text-xs font-semibold text-slate-700">Execution activity</h3>
                    <ol className="mt-2 space-y-2" aria-live={isActiveRun ? 'polite' : undefined}>
                      {run.events.slice(0, 8).map((event) => (
                        <li key={event.id} className="flex min-w-0 items-start gap-2 text-xs">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />
                          <span className="min-w-0 flex-1 text-slate-700">{event.message}</span>
                          {event.created_at && (
                            <time className="shrink-0 text-slate-500" dateTime={event.created_at}>
                              {Number.isNaN(new Date(event.created_at).getTime()) ? '' : new Date(event.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                            </time>
                          )}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}

                {run.finalOutput && (() => {
                  const linkedBuild = (builds || []).find((b) => b.runId === run.id);
                  return (
                    <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                          Synthesized Deliverable · {run.verificationStatus === 'verified' ? 'Independent Review Passed' : run.verificationStatus === 'structural_checks_passed' ? 'Structural Checks Passed' : run.verificationStatus === 'issues_found' ? 'Evidence Issues Found' : run.verificationStatus?.startsWith('model_review_') ? 'Model Review Needs Attention' : run.verificationStatus === 'pending' ? 'Verification Running' : 'Verification Pending'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleSpeechOutput(run)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-[11px] font-medium transition"
                            title={speakingRunId === run.id ? 'Stop speaking' : 'Read deliverable aloud'}
                          >
                            {speakingRunId === run.id ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                            <span>{speakingRunId === run.id ? 'Stop' : 'Read aloud'}</span>
                          </button>
                          {linkedBuild && (
                            <button
                              type="button"
                              onClick={() => onOpenBuild(linkedBuild.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium transition shadow-2xs"
                            >
                              <Play className="w-3 h-3" />
                              <span>Preview in My Builds</span>
                            </button>
                          )}
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            ${run.totalCost == null ? 'Cost unavailable' : '$' + run.totalCost.toFixed(4)}
                          </span>
                        </div>
                      </div>
                      {run.verificationNote && (
                        <div className={`rounded-xl border px-3 py-2.5 space-y-2 ${run.verificationStatus === 'structural_checks_passed' ? 'border-emerald-200 bg-emerald-50/60' : run.verificationStatus === 'issues_found' || run.verificationStatus === 'unavailable' ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200 bg-slate-50'}`}>
                          <p className="text-[11px] text-slate-700">{run.verificationNote}</p>
                          {run.verificationSummary && (
                            <p className="text-[11px] leading-relaxed text-slate-600">{run.verificationSummary}</p>
                          )}
                          {run.verificationChecks?.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {run.verificationChecks.map((check) => (
                                <div key={check.id} className="flex items-start gap-1.5 text-[10.5px] text-slate-600">
                                  <span className={check.passed ? 'text-emerald-700' : 'text-amber-700'}>{check.passed ? '✓' : '!'}</span>
                                  <span>{check.label}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {/* Citations & Evidence Section */}
                      {run.citations && run.citations.length > 0 && (
                        <CitationRenderer
                          content={run.finalOutput || ''}
                          citations={run.citations.map((cit) => ({
                            url: `key://citation/${cit.source}:${cit.id}`,
                            title: cit.source
                          }))}
                        />
                      )}
                      {/* Agent Collaboration Section */}
                      {run.agentCollaboration && run.agentCollaboration.length > 0 && (
                        <div className="mt-4 p-3 rounded-lg bg-slate-50 border border-slate-200/50 text-xs text-slate-600">
                          <div className="flex items-center gap-2 mb-1">
                            <Bot className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Agent Collaboration ({run.agentCollaboration.length})</span>
                          </div>
                          <div className="space-y-1 max-h-40 overflow-y-auto">
                            {run.agentCollaboration.map((collab, i) => (
                              <div key={i} className="flex items-start gap-1.5 text-[10px] text-slate-500">
                                <span className="font-medium text-slate-700">{collab.agentName}:</span>
                                <span className="flex-1 truncate">{collab.message}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {/* Execution Transparency Section */}
                      <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200/50 text-xs text-slate-600">
                        <span className="font-semibold text-slate-700">Execution Transparency</span>
                        <div className="grid grid-cols-2 gap-2 mt-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-600">
                            Mode: Full Detail
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-600">
                            Verification: Active
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="px-4 sm:px-6 pb-3 pt-1.5 shrink-0">
        <form
          onSubmit={handleDispatch}
          onDragOver={(event) => { if (event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setIsDraggingFiles(true); } }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsDraggingFiles(false); }}
          onDrop={handleFileDrop}
          className={`key-orchestrator__composer key-orchestrator__composer--compact max-w-2xl mx-auto relative bg-white/95 backdrop-blur-md shadow-sm rounded-2xl border px-3 py-2 transition focus-within:border-blue-400 ${isDraggingFiles ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200/90'}`}
        >
          {isDraggingFiles && <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border border-dashed border-blue-400 bg-blue-50/95 text-sm font-medium text-blue-800" role="status">Drop supported text files to attach</div>}
          {routingPopoverOpen && (
            <div className="absolute bottom-full left-2 mb-2 w-64 rounded-xl bg-white border border-slate-200 shadow-lg p-3 space-y-2.5 z-30 text-xs">
              <div className="font-semibold text-slate-800">Model routing profile</div>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100">
                {[
                  { id: 'cost', label: 'Fast' },
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'quality', label: 'Quality' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRoutingStrategy(opt.id)}
                    className={`py-1 rounded-md text-[11px] font-medium ${
                      routingStrategy === opt.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {voiceStatus && <p className="px-1 text-xs text-slate-600" role="status" aria-live="polite">{voiceStatus}</p>}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[11px] text-slate-700"
                >
                  <span className="truncate max-w-[120px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="w-3 h-3 text-slate-400" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".c,.cc,.conf,.css,.csv,.go,.h,.hpp,.html,.ini,.java,.js,.jsx,.json,.jsonl,.log,.md,.mjs,.py,.rb,.rs,.sh,.sql,.svg,.toml,.ts,.tsx,.txt,.xml,.yaml,.yml,text/*,application/json"
              onChange={handleFileAttach}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              title="Attach file"
              aria-label="Attach text files"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setRoutingPopoverOpen((o) => !o)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              title="Routing & mode options"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleDictation}
              className={`p-1.5 rounded-lg transition ${dictating ? 'bg-blue-50 text-blue-700' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}
              title={dictating ? 'Stop voice input' : 'Dictate follow-up'}
              aria-label={dictating ? 'Stop voice input' : 'Start voice input'}
            >
              <Mic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleLocalRecording}
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[10px] transition ${localRecording ? 'bg-rose-50 text-rose-700' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}
              title={localRecording ? 'Stop local Whisper recording' : 'Record follow-up for local Whisper'}
              aria-label={localRecording ? 'Stop local recording' : 'Start local recording'}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Local</span>
            </button>
            <textarea
              ref={composerInputRef}
              aria-label="Send a follow-up objective"
              rows={1}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleDispatch();
                }
              }}
              placeholder={buildUpdateTarget ? `What should change in ${buildUpdateTarget.title}?` : "Send a follow-up objective..."}
              className="flex-1 min-w-0 resize-none bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none py-1"
            />

            <span className="hidden sm:inline font-mono text-[10.5px] text-slate-400 tabular-nums shrink-0">
              ~{draftTokens} · {sessionTokensTotal.toLocaleString()} tok
            </span>

            {activeRunToStop && (
              <button
                type="button"
                onClick={() => onCancelRun(activeRunToStop.id)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-600"
                aria-label="Stop the active orchestration run"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="submit"
              disabled={!prompt.trim() || isBusy}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 focus-visible:outline-offset-2"
              title={isBusy ? 'Wait for the active run or stop it before sending' : 'Send objective'}
              aria-label="Send objective"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 7. TASKS, AGENTS, MEMORY, HISTORY, USAGE, PROJECTS & SETTINGS WORKSPACES
// ============================================================================

function TasksAndTopologyWorkspace({ activeRun, agents, providers, onInspectTask }) {
  const [viewMode, setViewMode] = useState('topology');
  const tasks = activeRun?.tasks || [];

  return (
    <div className="key-tasks-workspace space-y-4 min-w-0">
      <SectionHeader
        title="Tasks & Live Agent Topology"
        subtitle={
          activeRun
            ? `Active Run: ${activeRun.objective.slice(0, 72)}`
            : 'Submit an objective in Orchestrator to inspect live agent routing and task dependencies.'
        }
        action={
          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('topology')}
              aria-pressed={viewMode === 'topology'}
              className={`px-3 py-1 rounded-md font-medium transition ${
                viewMode === 'topology' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Task Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`px-3 py-1 rounded-md font-medium transition ${
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Task Queue ({tasks.length})
            </button>
          </div>
        }
      />

      {viewMode === 'topology' ? (
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 text-white">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-mono text-xs font-bold">
                SUP
              </div>
              <div>
                <div className="text-xs font-semibold">Supervisor Core & Context Router</div>
                <div className="text-[11px] text-slate-400">
                  Coordinates {agents.filter((a) => a.enabled).length} active agents across{' '}
                  {providers.filter((p) => p.enabled).length} providers
                </div>
              </div>
            </div>
            {activeRun && <RunStatusBadge status={activeRun.status} />}
          </div>

          {tasks.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {agents.map((ag) => (
                <div
                  key={ag.id}
                  className={`p-3.5 rounded-xl border transition ${
                    ag.enabled
                      ? 'bg-slate-50/70 border-slate-200/80'
                      : 'bg-slate-50/40 border-slate-200/50 opacity-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{ag.name}</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                      {ag.role}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-slate-500 mt-1.5">{ag.description}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onInspectTask(task)}
                  aria-label={`Inspect task ${task.id}: ${task.title}`}
                  className="w-full text-left py-3.5 px-2 hover:bg-slate-50/70 transition-colors space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2"><span className="font-mono text-[11px] text-slate-500">{task.id}</span><span className="truncate text-sm font-semibold text-slate-900">{task.title}</span></span>
                    <TaskStatusBadge status={task.status} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>Agent: {task.assignedAgentName}</span>
                    <span className="font-mono">{task.modelId || 'auto-route'}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">{task.description}</p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="text-slate-500">{task.dependencies?.length ? 'Depends on' : 'No prerequisites'}</span>
                    {(task.dependencies || []).map((dependency) => <span key={dependency} className="rounded bg-key-selection px-1.5 py-0.5 font-mono text-key-primary">{dependency}</span>)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
          {tasks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No tasks in the active run yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onInspectTask(task)}
                  aria-label={`Inspect task ${task.id}: ${task.title}`}
                  className="w-full text-left p-4 hover:bg-slate-50 flex flex-wrap items-center justify-between gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-key-primary"
                >
                  <span className="flex flex-wrap items-center justify-between gap-3 w-full">
                  <span className="block space-y-0.5 min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-700">{task.id}</span>
                      <span className="text-xs font-semibold text-slate-900 truncate">{task.title}</span>
                    </span>
                    <span className="block text-xs text-slate-500 truncate">{task.description}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-slate-500">{task.modelId || 'pending'}</span>
                    <TaskStatusBadge status={task.status} />
                  </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AgentsManagementWorkspace({ agents, onAgentsChange, providers, showToast }) {
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('specialist');
  const [newPrompt, setNewPrompt] = useState('');
  const [editingAgentId, setEditingAgentId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const handleCreateAgent = async (event) => {
    event.preventDefault();
    if (!newName.trim()) return;
    try {
      const saved = await onAgentsChange([...agents, {
      id: `agent-${Date.now()}`, name: newName.trim(), role: newRole.trim() || 'specialist',
      runtimeType: 'native', description: 'Custom user-configured specialist agent.',
      capabilities: ['reasoning', 'analysis', 'coding'], preferredProviderId: 'auto',
      preferredModelId: 'auto', enabled: true,
      systemPrompt: newPrompt.trim() || `You are ${newName.trim()}, a specialized K.E.Y. agent.`
      }]);
      if (saved === false) return;
      setNewName(''); setNewPrompt('');
      showToast('Added specialist agent to workforce.', 'success');
    } catch (error) {
      showToast(error.message || 'Could not add this specialist agent.', 'error');
    }
  };
  const beginEdit = (agent) => {
    setEditingAgentId(agent.id);
    setEditDraft({ name: agent.name || '', role: agent.role || 'specialist', description: agent.description || '', systemPrompt: agent.systemPrompt || '', runtimeType: agent.runtimeType || 'native', capabilitiesText: (agent.capabilities || []).join(', ') });
  };
  const updateDraft = (field, value) => setEditDraft((current) => ({ ...current, [field]: value }));
  const saveAgent = async (event) => {
    event.preventDefault();
    if (!editDraft?.name.trim() || !editDraft?.role.trim()) return;
    const capabilities = [...new Set(editDraft.capabilitiesText.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean))].slice(0, 40);
    const updatedAgent = { name: editDraft.name.trim(), role: editDraft.role.trim(), description: editDraft.description.trim().slice(0, 500), systemPrompt: editDraft.systemPrompt.slice(0, 12000), runtimeType: ['native', 'tool', 'mcp'].includes(editDraft.runtimeType) ? editDraft.runtimeType : 'native', capabilities };
    const saved = await onAgentsChange(agents.map((agent) => agent.id === editingAgentId ? { ...agent, ...updatedAgent } : agent));
    if (saved === false) return;
    setEditingAgentId(null); setEditDraft(null);
  };

  const runtimeLabel = (agent) => agent.runtimeType === 'mcp' ? 'MCP tool' : agent.runtimeType === 'tool' ? 'Tool agent' : 'Native agent';
  const enabledCount = agents.filter((agent) => agent.enabled).length;
  const boundCount = agents.filter((agent) => agent.preferredProviderId && agent.preferredProviderId !== 'auto').length;

  return (
    <section className="key-agents space-y-5 min-w-0">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><h1 className="text-2xl font-semibold tracking-tight text-slate-950">AI agents</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Shape your specialist team, define responsibilities and choose which connected models each agent can use.</p></div>
        <a href="#agent-create" className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-700"><Plus className="h-4 w-4" /> Create agent</a>
      </header>

      <div className="flex flex-wrap items-center gap-x-7 gap-y-2 border-y border-slate-200 py-3 text-xs" aria-label="Agent totals">
        <span className="text-slate-600"><strong className="mr-1.5 font-semibold text-slate-900 tabular-nums">{agents.length}</strong> specialist agents</span>
        <span className="text-slate-600"><strong className="mr-1.5 font-semibold text-slate-900 tabular-nums">{enabledCount}</strong> available to orchestrator</span>
        <span className="text-slate-600"><strong className="mr-1.5 font-semibold text-slate-900 tabular-nums">{boundCount}</strong> pinned model bindings</span>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-slate-950">Your workforce</h2><p className="mt-0.5 text-xs text-slate-500">Each agent has its own role, capabilities and model preference.</p></div><span className="text-[11px] font-medium text-slate-500">{agents.length} configured</span></div>
        {agents.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><Bot className="mx-auto h-7 w-7 text-slate-400" /><h3 className="mt-3 text-sm font-semibold text-slate-900">No specialist agents yet</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500">Create your first specialist and define what it should handle.</p><a href="#agent-create" className="mt-4 inline-flex rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">Create first agent</a></div> :
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {agents.map((agent) => <article key={agent.id} className={`py-4 sm:py-5 transition ${agent.enabled ? '' : 'opacity-70'}`}>
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700"><Bot className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-slate-950">{agent.name}</h3><span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">{agent.role}</span></div><p className="mt-1 text-xs leading-5 text-slate-500">{agent.description || 'No description added.'}</p><div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-md border border-slate-200 px-2 py-1 text-[10px] text-slate-500">{runtimeLabel(agent)}</span>{(agent.capabilities || []).slice(0,5).map((capability) => <span key={capability} className="rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-600">{capability}</span>)}</div></div>
                <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${agent.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{agent.enabled ? 'Available' : 'Paused'}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <label className="min-w-0 flex-1 text-[10px] font-medium text-slate-500">Preferred model<select aria-label={`Model binding for ${agent.name}`} value={agent.preferredModelId === 'auto' ? 'auto' : `${agent.preferredProviderId}::${agent.preferredModelId}`} onChange={(event) => {const value=event.target.value;if(value==='auto') onAgentsChange(agents.map((item)=>item.id===agent.id?{...item,preferredProviderId:'auto',preferredModelId:'auto'}:item));else{const [providerId,modelId]=value.split('::');onAgentsChange(agents.map((item)=>item.id===agent.id?{...item,preferredProviderId:providerId,preferredModelId:modelId}:item));}}} className="mt-1 block w-full max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono text-slate-700"><option value="auto">Automatic routing</option>{providers.filter((provider)=>provider.enabled).flatMap((provider)=>(provider.models||[]).filter((model)=>model.enabled!==false).map((model)=><option key={`${provider.id}::${model.id}`} value={`${provider.id}::${model.id}`}>{provider.name}: {model.id}</option>))}</select></label>
                <div className="flex shrink-0 items-center gap-1.5"><button type="button" onClick={()=>beginEdit(agent)} aria-label={`Edit ${agent.name}`} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Configure</button><button type="button" onClick={()=>onAgentsChange(agents.map((item)=>item.id===agent.id?{...item,enabled:!item.enabled}:item))} aria-pressed={agent.enabled} className={`rounded-lg px-3 py-2 text-[11px] font-semibold ${agent.enabled?'bg-slate-100 text-slate-700 hover:bg-slate-200':'bg-emerald-700 text-white hover:bg-emerald-800'}`}>{agent.enabled?'Pause':'Enable'}</button></div>
              </div>
              {editingAgentId === agent.id && editDraft && <form onSubmit={saveAgent} className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-semibold text-slate-800">Edit specialist configuration</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><label className="text-[10px] font-medium text-slate-600">Name<input value={editDraft.name} onChange={(event)=>updateDraft('name',event.target.value)} maxLength={120} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label><label className="text-[10px] font-medium text-slate-600">Role<input value={editDraft.role} onChange={(event)=>updateDraft('role',event.target.value)} maxLength={64} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label></div>
                <label className="block text-[10px] font-medium text-slate-600">Description<input value={editDraft.description} onChange={(event)=>updateDraft('description',event.target.value)} maxLength={500} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
                <label className="block text-[10px] font-medium text-slate-600">Capabilities (comma-separated)<input value={editDraft.capabilitiesText} onChange={(event)=>updateDraft('capabilitiesText',event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
                <label className="block text-[10px] font-medium text-slate-600">Runtime<select value={editDraft.runtimeType} onChange={(event)=>updateDraft('runtimeType',event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"><option value="native">Native agent</option><option value="tool">Tool agent</option><option value="mcp">MCP agent</option></select></label>
                <label className="block text-[10px] font-medium text-slate-600">System instructions<textarea value={editDraft.systemPrompt} onChange={(event)=>updateDraft('systemPrompt',event.target.value)} maxLength={12000} rows={4} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-relaxed" /></label>
                <div className="flex justify-end gap-2"><button type="button" onClick={()=>{setEditingAgentId(null);setEditDraft(null);}} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white">Save changes</button></div>
              </form>}
            </article>)}
          </div>}
      </div>

      <form id="agent-create" onSubmit={handleCreateAgent} className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Plus className="h-5 w-5" /></div><div><h2 className="text-sm font-semibold text-slate-950">Create a specialist agent</h2><p className="mt-1 text-xs leading-5 text-slate-500">Give your agent a clear responsibility and instructions. You can bind it to a connected model afterward.</p></div></div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-[11px] font-medium text-slate-600">Agent name<input type="text" required value={newName} onChange={(event)=>setNewName(event.target.value)} maxLength={120} placeholder="e.g. Security reviewer" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400" /></label><label className="text-[11px] font-medium text-slate-600">Role<input type="text" value={newRole} onChange={(event)=>setNewRole(event.target.value)} maxLength={64} placeholder="e.g. security, research, coding" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400" /></label></div>
        <label className="mt-3 block text-[11px] font-medium text-slate-600">System instructions<textarea rows={4} maxLength={12000} value={newPrompt} onChange={(event)=>setNewPrompt(event.target.value)} placeholder="Describe responsibilities, boundaries, preferred methods and expected output…" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm leading-6 text-slate-900 outline-none focus:border-slate-400" /></label>
        <div className="mt-3 flex justify-end"><button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700"><Plus className="h-3.5 w-3.5" /> Add to workforce</button></div>
      </form>
    </section>
  );
}


function MemoryContextWorkspace({ memories, activeProjectId, onAddMemory, onUpdateMemory, onDeleteMemory }) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState('decision');
  const [editingMemoryId, setEditingMemoryId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const handleSave = async (event) => {
    event.preventDefault();
    if (!title.trim() || !summary.trim()) return;
    const saved = await onAddMemory({ id: `mem-${Date.now()}`, projectId: activeProjectId, category, title: title.trim(), summary: summary.trim(), source: 'Manual Project Decision', createdAt: new Date().toISOString() });
    if (saved === false) return;
    setTitle('');
    setSummary('');
  };

  const beginEdit = (memory) => {
    setEditingMemoryId(memory.id);
    setEditDraft({ title: memory.title || '', summary: memory.summary || '', category: memory.category || 'discovery', source: memory.source || 'Manual Project Decision' });
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editDraft?.title.trim() || !editDraft?.summary.trim()) return;
    const saved = await onUpdateMemory(editingMemoryId, { ...editDraft, title: editDraft.title.trim(), summary: editDraft.summary.trim() });
    if (saved === false) return;
    setEditingMemoryId(null);
    setEditDraft(null);
  };

  return (
    <div className="key-memory-workspace workspace-management space-y-5 min-w-0">
      <SectionHeader title="Shared Project Memory & Context" subtitle="Review and maintain project decisions and discoveries selectively retrieved by downstream agents." />
      <form onSubmit={handleSave} className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
        <div className="font-semibold text-slate-900">Add project context</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="sm:col-span-2 space-y-1 text-[10px] font-medium text-slate-600">Entry title
            <input type="text" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Decision or fact title..." className="w-full px-3 py-2 rounded-lg border border-slate-200" />
          </label>
          <label className="space-y-1 text-[10px] font-medium text-slate-600">Category
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white">
              <option value="decision">Architectural decision</option><option value="discovery">Shared discovery</option>
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-[10px] font-medium text-slate-600">Context summary
          <textarea rows={3} required maxLength={10000} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="Concise context summary injected into relevant downstream tasks..." className="w-full px-3 py-2 rounded-lg border border-slate-200" />
        </label>
        <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white font-medium">Store context entry</button>
      </form>

      <div className="divide-y divide-slate-200 border-y border-slate-200">
        {memories.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <Database className="mx-auto h-5 w-5 text-slate-400" />
            <p className="mt-2 text-xs font-medium text-slate-700">No stored project context yet</p>
            <p className="mt-1 text-[11px] text-slate-500">Add a decision or discovery above to give agents durable project context.</p>
          </div>
        ) : memories.map((memory) => (
          <div key={memory.id} className="workspace-management__card bg-white py-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] uppercase">{memory.category}</span>
                  <h3 className="text-xs font-semibold text-slate-900">{memory.title}</h3>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">{memory.summary}</p>
                <p className="text-[10px] text-slate-400">{memory.source || 'Project context'}{memory.createdAt ? ` · ${new Date(memory.createdAt).toLocaleDateString()}` : ''}</p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => beginEdit(memory)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50" aria-label={`Edit ${memory.title}`}>Edit</button>
                <button type="button" onClick={() => { if (window.confirm(`Delete context entry "${memory.title}"?`)) onDeleteMemory(memory.id); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700" aria-label={`Delete ${memory.title}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {editingMemoryId === memory.id && editDraft && (
              <form onSubmit={saveEdit} className="workspace-management__editor space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold text-slate-800">Edit context entry</div>
                <label className="block space-y-1 text-[10px] font-medium text-slate-600">Title
                  <input value={editDraft.title} onChange={(event) => setEditDraft((current) => ({ ...current, title: event.target.value }))} maxLength={160} required className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" />
                </label>
                <label className="block space-y-1 text-[10px] font-medium text-slate-600">Category
                  <select value={editDraft.category} onChange={(event) => setEditDraft((current) => ({ ...current, category: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                    <option value="decision">Architectural decision</option><option value="discovery">Shared discovery</option>
                  </select>
                </label>
                <label className="block space-y-1 text-[10px] font-medium text-slate-600">Summary
                  <textarea value={editDraft.summary} onChange={(event) => setEditDraft((current) => ({ ...current, summary: event.target.value }))} maxLength={10000} rows={4} required className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-relaxed" />
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => { setEditingMemoryId(null); setEditDraft(null); }} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-medium text-slate-600">Cancel</button>
                  <button type="submit" className="rounded-lg bg-slate-900 px-3 py-1.5 text-[10px] font-semibold text-white">Save changes</button>
                </div>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SessionsAndHistoryWorkspace({
  sessions,
  runs,
  events,
  projects,
  onOpenSession,
  onNewChat,
  onDeleteSession
}) {
  const [search, setSearch] = useState('');

  const filteredSessions = useMemo(() => {
    if (!search.trim()) return sessions;
    const q = search.toLowerCase();
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, search]);

  return (
    <div className="key-history-workspace space-y-5 min-w-0">
      <SectionHeader
        title="Chat History & Execution Stream"
        subtitle="Resume previous multi-agent threads or inspect real-time orchestration telemetry."
        action={
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        }
      />

      <div className="relative max-w-md">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search conversation history..."
          aria-label="Search conversation history"
          className="w-full pl-8 pr-3 py-2 rounded-lg bg-white border border-slate-200 text-sm focus:border-key-primary focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 divide-y divide-slate-200 border-y border-slate-200">
          {filteredSessions.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center text-xs text-slate-500">
              No saved conversation threads yet.
            </div>
          ) : (
            filteredSessions.map((sess) => {
              const sessRuns = runs.filter((r) => (r.sessionId || 'default-session') === sess.id);
              const proj = projects.find((p) => p.id === sess.projectId);
              return (
                <div
                  key={sess.id}
                  className="bg-white py-3.5 flex items-center justify-between gap-3 transition-colors hover:bg-slate-50/70"
                >
                  <button
                    type="button"
                    onClick={() => onOpenSession(sess.id, sess.projectId)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="text-xs font-semibold text-slate-900 truncate">{sess.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      {proj?.name || 'Workspace'} · {sessRuns.length} run{sessRuns.length === 1 ? '' : 's'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(sess.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 shrink-0"
                    title="Delete thread"
                    aria-label={`Delete conversation ${sess.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="lg:col-span-5 border-y border-slate-200 py-3 space-y-2.5 max-h-[460px] overflow-y-auto">
          <div className="text-xs font-semibold text-slate-900">Recent Orchestration Events</div>
          {events.length === 0 ? (
            <p className="text-xs text-slate-400">No events recorded yet.</p>
          ) : (
            events.slice(0, 25).map((evt) => (
              <div key={evt.id} className="border-l-2 border-key-orchestration pl-3 py-1.5 text-xs space-y-0.5">
                <div className="font-medium text-slate-800">{evt.title}</div>
                {evt.detail && <div className="text-[11px] text-slate-500 truncate">{evt.detail}</div>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function UsageCostWorkspace({ runs, workspaceId }) {
  const [serverUsage, setServerUsage] = useState({ summary: null, events: [], nextCursor: null });
  const [serverUsageLoading, setServerUsageLoading] = useState(false);
  const [serverUsageError, setServerUsageError] = useState('');
  const loadServerUsage = useCallback(async (cursor = null, append = false) => {
    if (!workspaceId) return;
    setServerUsageLoading(true);
    try {
      const params = new URLSearchParams({ workspaceId, limit: '40' });
      if (cursor) params.set('before', cursor);
      const payload = await readProviderApiResponse(await fetch(`/api/v1/usage-events?${params.toString()}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' }
      }));
      setServerUsage((previous) => ({
        summary: payload.summary || null,
        events: append
          ? [...previous.events, ...(payload.events || []).filter((event) => !previous.events.some((item) => item.id === event.id))]
          : (payload.events || []),
        nextCursor: payload.page?.nextCursor || null
      }));
      setServerUsageError('');
    } catch (error) {
      setServerUsageError(error.message || 'Provider usage events could not be loaded.');
    } finally {
      setServerUsageLoading(false);
    }
  }, [workspaceId]);
  useEffect(() => {
    setServerUsage({ summary: null, events: [], nextCursor: null });
    if (workspaceId) void loadServerUsage();
  }, [workspaceId, loadServerUsage]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const rows = useMemo(() => buildUsageLedgerRows(runs), [runs]);
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.taskStatus !== statusFilter) return false;
      if (!needle) return true;
      return [row.objective, row.taskTitle, row.provider, row.model, row.runStatus, row.taskStatus]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
  }, [rows, query, statusFilter]);
  const totals = useMemo(() => {
    const reported = rows.filter((row) => row.inputTokens !== null && row.outputTokens !== null);
    return {
       input: reported.reduce((sum, row) => sum + row.inputTokens, 0),
       output: reported.reduce((sum, row) => sum + row.outputTokens, 0),
       reportedTasks: reported.length
     };
  }, [rows]);

  const exportCsv = () => {
    if (!filteredRows.length) return;
    const blob = new Blob([usageRowsToCsv(filteredRows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'key-usage-ledger.csv';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formatDate = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(date);
  };

  return (
    <div className="key-usage-workspace space-y-5 min-w-0">
      <SectionHeader
        title="Usage & Cost Intelligence"
        subtitle="Run-level provider usage and estimated BYOK spend. Token counts are shown only when reported by the provider."
        action={
          <button type="button" onClick={exportCsv} disabled={!filteredRows.length}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        }
      />

      <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800">Server-recorded provider calls</div>
            <p className="mt-1 text-[10px] text-slate-500">Persisted per-attempt telemetry, including fallback, failed and unresolved calls. No prompt or response content is exposed.</p>
          </div>
          <button type="button" onClick={() => loadServerUsage()} disabled={serverUsageLoading}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            {serverUsageLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        {serverUsageError && <div role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-[11px] text-rose-700">{serverUsageError}</div>}
        {serverUsage.summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 border-b border-slate-100 px-4 py-3 text-[11px] tabular-nums">
            <div><div className="text-slate-400">Provider calls</div><div className="mt-1 font-semibold text-slate-800">{serverUsage.summary.totalEvents}</div></div>
            <div><div className="text-slate-400">Reported</div><div className="mt-1 font-semibold text-slate-800">{serverUsage.summary.reportedEvents}</div></div>
            <div><div className="text-slate-400">Partial</div><div className="mt-1 font-semibold text-slate-800">{serverUsage.summary.partialEvents}</div></div>
            <div><div className="text-slate-400">Missing</div><div className="mt-1 font-semibold text-slate-800">{serverUsage.summary.missingEvents}</div></div>
            <div><div className="text-slate-400">Unresolved</div><div className="mt-1 font-semibold text-amber-700">{serverUsage.summary.unresolvedEvents}</div></div>
          </div>
        )}
        {serverUsage.events.length ? (
          <div className="divide-y divide-slate-200 lg:hidden">
            {serverUsage.events.map((event) => {
              const token = (value) => value === null || value === undefined ? '—' : Number(value).toLocaleString();
              return <article key={event.id} className="px-4 py-3 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="font-semibold text-slate-900 break-words">{event.provider}</h3><p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{event.modelId}</p></div>
                  <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-medium capitalize text-slate-700">{event.outcome}</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums">
                  <div><dt className="text-[10px] text-slate-500">Input</dt><dd className="mt-0.5 font-mono text-slate-800">{token(event.inputTokens)}</dd></div>
                  <div><dt className="text-[10px] text-slate-500">Output</dt><dd className="mt-0.5 font-mono text-slate-800">{token(event.outputTokens)}</dd></div>
                  <div><dt className="text-[10px] text-slate-500">Estimate</dt><dd className="mt-0.5 font-mono text-slate-800">{event.estimatedCost == null ? 'Unavailable' : '$' + Number(event.estimatedCost).toFixed(6)}</dd></div>
                  <div><dt className="text-[10px] text-slate-500">Usage / pricing</dt><dd className="mt-0.5 capitalize text-slate-700">{event.usageStatus} · {event.pricingStatus || 'unavailable'}</dd></div>
                </dl>
                <details className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                  <summary className="min-h-9 cursor-pointer py-1 font-medium text-slate-700">More call details</summary>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 py-2">
                    <div><dt className="text-slate-400">Cached input</dt><dd>{token(event.cachedInputTokens)}</dd></div>
                    <div><dt className="text-slate-400">Cache creation</dt><dd>{token(event.cacheCreationInputTokens)}</dd></div>
                    <div><dt className="text-slate-400">Reasoning</dt><dd>{token(event.reasoningOutputTokens)}</dd></div>
                    <div><dt className="text-slate-400">Attempt / route</dt><dd>{event.attemptNumber} / {event.routeIndex + 1}</dd></div>
                    <div className="col-span-2"><dt className="text-slate-400">Started</dt><dd>{event.startedAt ? new Date(event.startedAt).toLocaleString() : '—'}</dd></div>
                    {event.errorCode && <div className="col-span-2"><dt className="text-slate-400">Error</dt><dd className="break-words text-amber-700">{event.errorCode}</dd></div>}
                  </dl>
                </details>
              </article>;
            })}
          </div>
        ) : <div className="px-4 py-5 text-xs text-slate-400 lg:hidden">{serverUsageLoading ? 'Loading provider-call telemetry…' : 'No server-recorded provider calls are available for this workspace yet.'}</div>}
        {serverUsage.events.length ? <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Provider / model</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Usage</th><th className="px-3 py-2 text-right">Input</th><th className="px-3 py-2 text-right">Output</th><th className="px-3 py-2 text-right">Cached input</th><th className="px-3 py-2 text-right">Cache creation</th><th className="px-3 py-2 text-right">Reasoning</th><th className="px-3 py-2 text-right">Server estimate</th><th className="px-3 py-2">Pricing</th><th className="px-3 py-2">Started</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {serverUsage.events.map((event) => {
                  const token = (value) => value === null || value === undefined ? '—' : Number(value).toLocaleString();
                  return <tr key={event.id} className="text-slate-600">
                    <td className="px-3 py-2"><div className="font-medium text-slate-800">{event.provider}</div><div className="text-[10px] text-slate-400">{event.modelId}</div><div className="text-[10px] text-slate-400">Attempt {event.attemptNumber} · route {event.routeIndex + 1}</div></td>
                    <td className="px-3 py-2"><span className="capitalize">{event.outcome}</span>{event.errorCode && <div className="text-[10px] text-amber-700">{event.errorCode}</div>}</td>
                    <td className="px-3 py-2 capitalize">{event.usageStatus}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{token(event.inputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{token(event.outputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{token(event.cachedInputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{token(event.cacheCreationInputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{token(event.reasoningOutputTokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{event.estimatedCost === null || event.estimatedCost === undefined ? '—' : '$' + Number(event.estimatedCost).toFixed(6)}</td>
                    <td className="px-3 py-2 capitalize">{event.pricingStatus || 'unavailable'}{event.pricingRateId && <div className="text-[10px] text-slate-400">Rate snapshot saved</div>}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{event.startedAt ? new Date(event.startedAt).toLocaleString() : '—'}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div> : <div className="hidden px-4 py-5 text-xs text-slate-400 lg:block">{serverUsageLoading ? 'Loading provider-call telemetry…' : 'No server-recorded provider calls are available for this workspace yet.'}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
          <span className="text-[10px] text-slate-400">Server estimates appear only when a verified, effective-dated rate and all billable usage categories are available. Unpriced calls remain unavailable.</span>
          {serverUsage.nextCursor && <button type="button" onClick={() => loadServerUsage(serverUsage.nextCursor, true)} disabled={serverUsageLoading} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">Load older events</button>}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-x-8 gap-y-4 border-y border-slate-200 py-3 tabular-nums">
        <div><div className="text-xs text-slate-500">Reported tokens</div><div className="mt-1 text-base font-semibold text-slate-900">{(totals.input + totals.output).toLocaleString()}</div><div className="text-xs text-slate-500">{totals.reportedTasks} of {rows.length} tasks</div></div>
        <div><div className="text-xs text-slate-500">Input tokens</div><div className="mt-1 text-base font-semibold text-slate-900">{totals.input.toLocaleString()}</div></div>
        <div><div className="text-xs text-slate-500">Output tokens</div><div className="mt-1 text-base font-semibold text-slate-900">{totals.output.toLocaleString()}</div></div>
        <div><div className="text-xs text-slate-500">Known server estimate</div><div className="mt-1 text-base font-semibold text-slate-900">{serverUsage.summary?.knownEstimatedCostUsd == null ? 'Unavailable' : '$' + Number(serverUsage.summary.knownEstimatedCostUsd).toFixed(4)}</div><div className="text-xs text-slate-500">{serverUsage.summary ? `${serverUsage.summary.pricedEvents || 0} of ${serverUsage.summary.totalEvents || 0} calls priced` : 'No pricing summary returned'}</div></div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label="Search usage ledger" placeholder="Search objectives, tasks, providers or models"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter usage by task status"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-400">
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="running">Running</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div className="text-xs font-semibold text-slate-800">Task usage ledger</div>
          <div className="text-[10px] text-slate-400 tabular-nums">{filteredRows.length} of {rows.length} tasks</div>
        </div>
        {filteredRows.length ? (
          <div className="divide-y divide-slate-200 md:hidden">
            {filteredRows.map((row, index) => (
              <article key={`${row.createdAt}-${row.taskTitle}-${index}`} className="space-y-2.5 px-4 py-3 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="font-semibold text-slate-900 break-words">{row.taskTitle}</h3><p className="mt-1 line-clamp-2 text-slate-500">{row.objective}</p></div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-700">{row.taskStatus}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="min-w-0 break-all">{row.provider || 'Provider unavailable'} · {row.model || 'Model unavailable'}</span>
                  <time className="shrink-0">{formatDate(row.createdAt)}</time>
                </div>
                <dl className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 tabular-nums">
                  <div><dt className="text-[10px] text-slate-500">Input / output</dt><dd className="mt-0.5 font-mono text-slate-700">{row.inputTokens == null || row.outputTokens == null ? 'Not reported' : `${row.inputTokens.toLocaleString()} / ${row.outputTokens.toLocaleString()}`}</dd></div>
                  <div><dt className="text-[10px] text-slate-500">Estimate</dt><dd className="mt-0.5 font-mono text-slate-700">{row.estimatedCost === null ? 'Unavailable' : row.estimatedCost.toFixed(4)}</dd></div>
                  <div><dt className="text-[10px] text-slate-500">Latency</dt><dd className="mt-0.5 font-mono text-slate-700">{row.latencyMs === null ? '—' : `${row.latencyMs.toLocaleString()} ms`}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        ) : null}
        {filteredRows.length ? (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Run / task</th>
                  <th className="px-4 py-3 font-semibold">Provider / model</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Input / output</th>
                  <th className="px-4 py-3 font-semibold text-right">Est. cost</th>
                  <th className="px-4 py-3 font-semibold text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, index) => (
                  <tr key={`${row.createdAt}-${row.taskTitle}-${index}`} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3 max-w-[300px]">
                      <div className="font-medium text-slate-800 break-words">{row.taskTitle}</div>
                      <div className="mt-1 text-[10px] text-slate-400">{formatDate(row.createdAt)}</div>
                      <div className="mt-1 text-[10px] text-slate-500 break-words">{row.objective}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-700">{row.provider || 'Provider unavailable'}</div>
                      <div className="mt-1 text-[10px] text-slate-400 break-all">{row.model || 'Model unavailable'}</div>
                      {row.fallbackUsed && <div className="mt-1 text-[10px] text-blue-700">Fallback route used</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">{row.taskStatus}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {row.inputTokens == null || row.outputTokens == null ? 'Not reported' : `${row.inputTokens.toLocaleString()} / ${row.outputTokens.toLocaleString()}`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {row.estimatedCost === null ? 'Unavailable' : `${row.estimatedCost.toFixed(4)}`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      {row.latencyMs === null ? '—' : `${row.latencyMs.toLocaleString()} ms`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-12 text-center">
            <Activity className="mx-auto h-6 w-6 text-slate-300" />
            <div className="mt-3 text-sm font-medium text-slate-700">{rows.length ? 'No matching usage records' : 'No usage records yet'}</div>
            <p className="mt-1 text-xs text-slate-500">{rows.length ? 'Try changing your search or status filter.' : 'Completed orchestration tasks will appear here when usage data is available.'}</p>
          </div>
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-slate-400">
        Costs are estimates based on the configured model price catalogue, not provider invoices. Unknown prices and unreported token counts remain unavailable. CSV exports usage metadata only; task outputs, prompts and credentials are excluded.
      </p>
    </div>
  );
}

function ProjectsWorkspace({ projects, activeProjectId, onSelectProject, onCreateProject, onUpdateProject }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const handleAdd = async (event) => {
    event.preventDefault();
    if (!name.trim()) return;
    const saved = await onCreateProject({ id: `proj-${Date.now().toString(36)}`, name: name.trim(), description: description.trim() || 'Dedicated multi-agent orchestration workspace.', createdAt: new Date().toISOString() });
    if (saved === false) return;
    setName('');
    setDescription('');
  };

  const beginEdit = (project) => {
    setEditingProjectId(project.id);
    setEditDraft({ name: project.name || '', description: project.description || '' });
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editDraft?.name.trim()) return;
    const saved = await onUpdateProject(editingProjectId, { name: editDraft.name.trim(), description: editDraft.description.trim() });
    if (saved === false) return;
    setEditingProjectId(null);
    setEditDraft(null);
  };

  return (
    <div className="key-projects-workspace workspace-management space-y-5 min-w-0">
      <SectionHeader title="Projects & Isolated Workspaces" subtitle="Manage project names and scope while keeping runs, conversations and shared agent memory isolated." />
      <form onSubmit={handleAdd} className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3 text-xs">
        <div className="font-semibold text-slate-900">Create a project</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 text-[10px] font-medium text-slate-600">Project name
            <input type="text" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Customer Portal" className="w-full px-3 py-2 rounded-lg border border-slate-200" />
          </label>
          <label className="space-y-1 text-[10px] font-medium text-slate-600">Scope and context
            <input type="text" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What belongs in this project?" className="w-full px-3 py-2 rounded-lg border border-slate-200" />
          </label>
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white font-medium">Create project</button>
      </form>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">No projects yet. Create your first project above.</div>
      ) : (
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {projects.map((project) => (
            <div key={project.id} className={`workspace-management__card py-4 space-y-3 ${project.id === activeProjectId ? 'bg-key-selection/40' : 'bg-white'}`}>
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => onSelectProject(project.id)} aria-pressed={project.id === activeProjectId} className="min-w-0 flex-1 text-left">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">{project.name}</span>
                    {project.id === activeProjectId && <span className="text-[10px] font-medium text-slate-700">Active</span>}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">{project.description || 'No project scope added.'}</span>
                  {project.updatedAt && <span className="mt-2 block text-[10px] text-slate-400">Updated {new Date(project.updatedAt).toLocaleDateString()}</span>}
                </button>
                <button type="button" onClick={() => beginEdit(project)} className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50" aria-label={`Edit ${project.name}`}>Edit</button>
              </div>
              {editingProjectId === project.id && editDraft && (
                <form onSubmit={saveEdit} className="workspace-management__editor space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-semibold text-slate-800">Edit project details</div>
                  <label className="block space-y-1 text-[10px] font-medium text-slate-600">Project name
                    <input value={editDraft.name} onChange={(event) => setEditDraft((current) => ({ ...current, name: event.target.value }))} maxLength={120} required className="w-full rounded-md border border-slate-200 px-2.5 py-2 text-xs" />
                  </label>
                  <label className="block space-y-1 text-[10px] font-medium text-slate-600">Scope and context
                    <textarea value={editDraft.description} onChange={(event) => setEditDraft((current) => ({ ...current, description: event.target.value }))} maxLength={2000} rows={3} className="w-full rounded-md border border-slate-200 px-2.5 py-2 text-xs" />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => { setEditingProjectId(null); setEditDraft(null); }} className="rounded-md border border-slate-200 px-3 py-1.5 text-[10px] font-medium text-slate-600">Cancel</button>
                    <button type="submit" className="rounded-md bg-slate-900 px-3 py-1.5 text-[10px] font-semibold text-white">Save changes</button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 8. PUBLIC LEGAL & PRIVACY CENTER (PHASE 3 — ACCESSIBLE WITHOUT LOGIN)
// ============================================================================

function LegalAndComplianceWorkspace({ authUser, showToast }) {
  const [catalog, setCatalog] = useState(null);
  const [selectedDocId, setSelectedDocId] = useState('privacy_policy');
  const [consents, setConsents] = useState({});
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [analyticsOptIn, setAnalyticsOptIn] = useState(false);

  useEffect(() => {
    fetch('/api/v1/legal')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.documents) setCatalog(data);
      })
      .catch(() => {});

    if (authUser) {
      fetch('/api/v1/account/consents', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.latest) {
            setConsents(data.latest);
            setMarketingOptIn(Boolean(data.latest.marketing_communications?.granted));
            setAnalyticsOptIn(Boolean(data.latest.optional_telemetry?.granted));
          }
        })
        .catch(() => {});
    }
  }, [authUser]);

  const docs = catalog?.documents || [];
  const activeDoc = docs.find((d) => d.id === selectedDocId) || docs[0] || null;

  const handleSaveConsent = async (documentType, granted, lawfulBasis = 'consent') => {
    if (!authUser) {
      localStorage.setItem(`key_consent_${documentType}`, JSON.stringify({ granted, at: new Date().toISOString() }));
      showToast('Saved local browser consent preference.', 'info');
      return true;
    }
    try {
      const res = await fetch('/api/v1/account/consents', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          documentVersion: catalog?.version || '2026.1.0',
          granted,
          lawfulBasis
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Failed to record consent on server.');
      setConsents((prev) => ({ ...prev, [documentType]: data.consent }));
      showToast(granted ? `Recorded acceptance for ${documentType}.` : `Withdrew consent for ${documentType}.`, 'success');
      return true;
    } catch (error) {
      showToast(error.message || 'Failed to record consent on server.', 'error');
      return false;
    }
  };

  return (
    <div className="key-legal-workspace space-y-5 min-w-0">
      <SectionHeader
        title="Legal, Privacy & Compliance Center"
        subtitle={`Public launch disclosures (Version ${catalog?.version || '2026.1.0'}) · Accessible without login.`}
        action={
          authUser && (
            <button
              type="button"
              onClick={() => handleSaveConsent('terms_and_privacy_bundle', true, 'contract')}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            >
              {consents.terms_and_privacy_bundle?.granted ? 'Terms Accepted ✓' : 'Accept Terms & Privacy'}
            </button>
          )
        }
      />

      {catalog?.legalReviewNotice && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
          {catalog.legalReviewNotice}
        </div>
      )}

      {/* Granular Consent Controls (Cookie/Telemetry + Unbundled Marketing Opt-In) */}
      <div className="divide-y divide-slate-200 border-y border-slate-200 text-xs">
        <div className="flex items-start justify-between gap-3 py-4">
          <div>
            <div className="font-semibold text-slate-900">Marketing Communications (Opt-In Only)</div>
            <p className="text-slate-500 mt-0.5">
              Separate, unbundled consent for product release announcements. You may withdraw at any time.
            </p>
          </div>
          <button
            type="button"
            aria-pressed={marketingOptIn}
            onClick={() => {
              const next = !marketingOptIn;
              void handleSaveConsent('marketing_communications', next, 'consent').then((saved) => { if (saved) setMarketingOptIn(next); });
            }}
            className={`px-3 py-1.5 rounded-lg font-medium shrink-0 ${
              marketingOptIn ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {marketingOptIn ? 'Opted In' : 'Opted Out'}
          </button>
        </div>

        <div className="flex items-start justify-between gap-3 py-4">
          <div>
            <div className="font-semibold text-slate-900">Optional Diagnostics & Analytics</div>
            <p className="text-slate-500 mt-0.5">
              Strictly necessary session cookies are always active; non-essential telemetry requires explicit consent.
            </p>
          </div>
          <button
            type="button"
            aria-pressed={analyticsOptIn}
            onClick={() => {
              const next = !analyticsOptIn;
              void handleSaveConsent('optional_telemetry', next, 'consent').then((saved) => { if (saved) setAnalyticsOptIn(next); });
            }}
            className={`px-3 py-1.5 rounded-lg font-medium shrink-0 ${
              analyticsOptIn ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {analyticsOptIn ? 'Enabled' : 'Disabled'}
          </button>
        </div>
      </div>

      {/* 15 Launch Compliance Documents Master-Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 divide-y divide-slate-200 border-y border-slate-200 max-h-[540px] overflow-y-auto">
          {docs.length === 0 ? (
            <div className="p-4 text-xs text-slate-500">
              Approved Terms and Privacy documents are not published on this server. Do not open public registration until the required policies are reviewed and published.
            </div>
          ) : (
            docs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedDocId(doc.id)}
                className={`w-full text-left px-3 py-3 text-xs transition flex items-center gap-2 ${
                  activeDoc?.id === doc.id
                    ? 'bg-blue-50 text-blue-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="font-mono text-[10.5px] text-slate-400 w-5 shrink-0">
                  {String(doc.number).padStart(2, '0')}
                </span>
                <span className="truncate">{doc.title}</span>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 bg-white border-y border-slate-200 px-4 py-5 sm:px-6 space-y-3 min-h-[360px]">
          {activeDoc ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">
                  {activeDoc.number}. {activeDoc.title}
                </h2>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  v{activeDoc.version}
                </span>
              </div>
              <p className="text-xs font-medium text-slate-600">{activeDoc.summary}</p>
              <div className="max-w-3xl text-sm text-slate-700 whitespace-pre-line leading-7">
                {activeDoc.body}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">Select a policy document to inspect.</div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 9. GITHUB SKILLS & PLUGINS DIRECTORY
// ============================================================================

function SkillsPluginsWorkspace() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const resources = [
    { id: 'github-skills', name: 'GitHub Skills', kind: 'Skill', category: 'skills', description: 'Interactive, hands-on courses for learning GitHub workflows, collaboration, automation, and repository practices.', url: 'https://github.com/skills', source: 'GitHub' },
    { id: 'actions', name: 'GitHub Actions', kind: 'Automation', category: 'automation', description: 'Build, test, package, and deploy projects with repository-native CI/CD workflows.', url: 'https://docs.github.com/actions', source: 'GitHub Docs' },
    { id: 'codeql', name: 'CodeQL Code Scanning', kind: 'Security', category: 'security', description: 'Analyze code for security vulnerabilities and surface findings in repository security workflows.', url: 'https://codeql.github.com/docs/', source: 'GitHub' },
    { id: 'dependabot', name: 'Dependabot', kind: 'Security', category: 'security', description: 'Monitor dependency updates and open pull requests for supported package ecosystems and GitHub Actions.', url: 'https://docs.github.com/code-security/dependabot', source: 'GitHub Docs' },
    { id: 'marketplace', name: 'GitHub Marketplace', kind: 'Plugin directory', category: 'plugins', description: 'Discover GitHub Apps and Actions that extend repository workflows. Review permissions and publisher trust before installing.', url: 'https://github.com/marketplace?type=apps', source: 'GitHub Marketplace' },
    { id: 'apps', name: 'GitHub Apps', kind: 'Integration', category: 'plugins', description: 'Explore permission-scoped integrations for issues, pull requests, checks, deployments, and repository automation.', url: 'https://docs.github.com/apps', source: 'GitHub Docs' }
  ];
  const categories = [
    { id: 'all', label: 'All resources' },
    { id: 'skills', label: 'Skills' },
    { id: 'plugins', label: 'Plugins & Apps' },
    { id: 'automation', label: 'Automation' },
    { id: 'security', label: 'Security' }
  ];
  const normalized = query.trim().toLowerCase();
  const filtered = resources.filter((item) =>
    (category === 'all' || item.category === category) &&
    (!normalized || [item.name, item.kind, item.description, item.source].some((value) => value.toLowerCase().includes(normalized)))
  );

  return (
    <section className="space-y-6 min-w-0" aria-labelledby="skills-plugins-title">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Extend your workspace</div>
          <h1 id="skills-plugins-title" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">GitHub Skills &amp; Plugins</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Explore skills, GitHub Apps, and automation that can extend your development workflow.</p>
        </div>
        <a href="https://github.com/marketplace?type=apps" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">
          <Github className="h-4 w-4" /> Browse Marketplace <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </header>

      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5" aria-label="GitHub connection status">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-white p-2 text-slate-800"><Github className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold text-amber-950">GitHub account connection</h2><span className="rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-amber-800">Not connected in K.E.Y.</span></div>
            <p className="mt-1 text-xs leading-5 text-amber-900">This directory links to official GitHub resources. Installing an app here or authorizing repository access is not available yet; K.E.Y will not claim an integration is active until a permission-scoped GitHub connection is implemented.</p>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative min-w-0 flex-1"><span className="sr-only">Search GitHub skills and plugins</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search skills, plugins, automation…" className="min-h-11 w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100" /></label>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter resources">{categories.map((item) => <button key={item.id} type="button" onClick={() => setCategory(item.id)} aria-pressed={category === item.id} className={`min-h-10 shrink-0 rounded-lg px-3 text-xs font-medium ${category === item.id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{item.label}</button>)}</div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((item) => (
          <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{item.kind}</span><span className="text-[10px] text-slate-400">{item.source}</span></div>
            <h2 className="mt-3 text-sm font-semibold text-slate-950">{item.name}</h2>
            <p className="mt-1 flex-1 text-xs leading-5 text-slate-600">{item.description}</p>
            <a href={item.url} target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800">Open official resource <ArrowUpRight className="h-3.5 w-3.5" /></a>
          </article>
        ))}
      </div>
      {filtered.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No GitHub resources match that search.</div>}
      <p className="text-[11px] leading-5 text-slate-500">Only official documentation and directories are linked here. Review requested permissions, data access, and publisher details before authorizing third-party GitHub Apps.</p>
    </section>
  );
}

// ============================================================================
// 10. SRE OBSERVABILITY, TEAM RBAC & SETTINGS WORKSPACES
// ============================================================================

function SREObservabilityWorkspace({ backendOnline, authUser, workspaceId, providers, showToast }) {
  const [metricsSnapshot, setMetricsSnapshot] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [metricsError, setMetricsError] = useState('');

  const fetchMetrics = useCallback(async () => {
    if (!authUser) {
      setMetricsSnapshot(null);
      setMetricsError('Sign in to view authenticated workspace telemetry.');
      return false;
    }
    setLoadingMetrics(true);
    try {
      const res = await fetch('/api/v1/metrics', {
        credentials: 'include',
        headers: { 'x-workspace-id': workspaceId }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Server telemetry is not available.');
      setMetricsSnapshot(data);
      setMetricsError('');
      return true;
    } catch (error) {
      setMetricsSnapshot(null);
      setMetricsError(error.message || 'The telemetry service could not be reached.');
      return false;
    } finally {
      setLoadingMetrics(false);
    }
  }, [workspaceId, authUser]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  return (
    <div className="key-observability-workspace space-y-5 min-w-0">
      <SectionHeader
        title="Service & Workspace Telemetry"
        subtitle="Current API availability, server telemetry, and connected provider status."
        action={
          <button
            type="button"
            disabled={loadingMetrics}
            onClick={async () => {
              const refreshed = await fetchMetrics();
              showToast(refreshed ? 'Workspace telemetry refreshed.' : 'Telemetry could not be refreshed. Review the status below.', refreshed ? 'success' : 'warning');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        }
      />

      {!authUser && backendOnline && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800" role="status">
          Sign in to view workspace telemetry. Provider credentials remain in their server-side sessions.
        </div>
      )}

      {metricsError && authUser && <div role="alert" className="border-y border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{metricsError}</div>}

      <dl className="grid grid-cols-1 divide-y divide-slate-200 border-y border-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 tabular-nums">
        <div className="py-3 pr-4"><dt className="text-xs text-slate-500">API status</dt><dd className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><span className={`h-2 w-2 rounded-full ${backendOnline ? 'bg-emerald-600' : 'bg-amber-600'}`} />{backendOnline ? 'Reachable' : 'Unavailable'}</dd><dd className="mt-1 text-xs text-slate-500">{metricsSnapshot?.uptimeSec != null ? `Uptime ${metricsSnapshot.uptimeSec}s` : 'Runtime metrics unavailable'}</dd></div>
        <div className="py-3 pr-4"><dt className="text-xs text-slate-500">Queue</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{metricsSnapshot?.queue ? `${metricsSnapshot.queue.queued ?? '—'} queued · ${metricsSnapshot.queue.running ?? '—'} active` : 'Unavailable'}</dd><dd className="mt-1 text-xs text-slate-500">{metricsSnapshot?.queue ? `Dead-letter ${metricsSnapshot.queue.deadLetter ?? '—'}` : 'No queue telemetry returned'}</dd></div>
        <div className="py-3 pr-4"><dt className="text-xs text-slate-500">API latency</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{metricsSnapshot?.http ? `${metricsSnapshot.http.p95Ms ?? '—'} ms p95 · ${metricsSnapshot.http.avgMs ?? '—'} ms avg` : 'Unavailable'}</dd><dd className="mt-1 text-xs text-slate-500">No latency sample reported</dd></div>
        <div className="py-3 pr-4"><dt className="text-xs text-slate-500">Run quota</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{metricsSnapshot?.quota && metricsSnapshot.quota.runsToday != null && metricsSnapshot.quota.dailyRunLimit != null ? `${metricsSnapshot.quota.runsToday} / ${metricsSnapshot.quota.dailyRunLimit} runs` : 'Unavailable'}</dd><dd className="mt-1 text-xs text-slate-500">{metricsSnapshot?.quota?.planTier ? `Plan ${metricsSnapshot.quota.planTier}` : 'No quota telemetry returned'}</dd></div>
      </dl>

      <div className="space-y-3 border-b border-slate-200 pb-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Provider connection status</h3>
        </div>
        <div className="divide-y divide-slate-200 border-y border-slate-200 text-sm">
          {providers.map((p) => {
            const state = p.enabled ? p.status || 'status unavailable' : 'paused';
            return (
              <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 truncate">{p.name}</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize ${
                    state === 'connected' || state === 'tested'
                      ? 'bg-emerald-100 text-emerald-800'
                      : state === 'needs_reconnect'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {state.replace(/_/g, ' ')}
                </span>
              </div>
            );
          })}
          {providers.length === 0 && <p className="py-3 text-sm text-slate-500">No providers are configured for this workspace.</p>}
        </div>
      </div>
    </div>
  );
}

function SettingsWorkspace({
  maxConcurrency,
  setMaxConcurrency,
  backendOnline,
  authUser,
  onAuthCleared,
  workspaceId,
  onOpenVault,
  showToast
}) {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [invitations, setInvitations] = useState([]);
  const [invitationService, setInvitationService] = useState('checking');
  const [lastToken, setLastToken] = useState('');

  useEffect(() => {
    if (!authUser) return;
    fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`, {
      credentials: 'include',
      headers: { 'x-workspace-id': workspaceId }
    })
      .then(async (r) => {
        if (!r.ok) {
          setInvitationService('unavailable');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (d && Array.isArray(d.invitations)) {
          setInvitations(d.invitations);
          setInvitationService('available');
        }
      })
      .catch(() => setInvitationService('unavailable'));
  }, [authUser, workspaceId]);

  const handleInviteMember = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      const res = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': workspaceId
        },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Workspace invitations are not available on this server.');
      setInviteEmail('');
      setLastToken(data.inviteToken || '');
      setInvitations((prev) => [data.invitation, ...prev]);
      showToast('Workspace invitation created.', 'success');
    } catch (error) {
      setInvitationService('unavailable');
      showToast(error.message || 'Failed to create invitation.', 'error');
    }
  };

  const handleExportPersonalData = async () => {
    const res = await fetch('/api/v1/account/export', { credentials: 'include' });
    if (!res.ok) {
      showToast('Sign in to export personal data.', 'error');
      return;
    }
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `key-gdpr-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported portable GDPR JSON archive.', 'success');
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm('Permanently delete your account, owned workspaces, stored keys, and runs? This cannot be undone.')) {
      return;
    }
    const res = await fetch('/api/v1/account', { method: 'DELETE', credentials: 'include' });
    if (res.ok) {
      onAuthCleared?.();
      showToast('Account and owned workspace data permanently erased.', 'info');
    } else {
      showToast('Unable to delete account.', 'error');
    }
  };

  return (
    <div className="key-settings-workspace space-y-5 min-w-0">
      <SectionHeader
        title="System Settings, Team RBAC & Data Rights"
        subtitle="Configure DAG concurrency and review the account controls currently available in this beta."
      />

      <div className="rounded-2xl bg-white border border-slate-200/80 p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-slate-900">Parallel DAG Worker Concurrency</div>
            <div className="text-slate-500">Maximum independent tasks executed simultaneously per run.</div>
          </div>
          <select
            value={maxConcurrency}
            onChange={(e) => setMaxConcurrency(Number(e.target.value))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono"
          >
            <option value={1}>1 (Sequential)</option>
            <option value={2}>2 Workers</option>
            <option value={3}>3 Workers</option>
            <option value={4}>4 Workers</option>
          </select>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900">Backend Persistence & Tenant-Scoped SSE Stream</div>
            <div className="font-mono text-[11px] text-slate-500 mt-0.5">
              Workspace: {workspaceId} · Status: {backendOnline ? (authUser ? 'Authenticated Sync Active (/api/v1)' : 'Backend Online (Sign in to sync)') : 'Standalone Browser Mode'}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenVault}
            className="px-3.5 py-2 rounded-lg bg-slate-900 text-white font-medium"
          >
            Manage provider sessions
          </button>
        </div>
      </div>

      {authUser && (
        <>
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Workspace Invitations & RBAC</span>
            </div>
            {invitationService === 'available' && <form onSubmit={handleInviteMember} className="flex flex-wrap gap-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-md border border-slate-200 focus:border-blue-500 focus:outline-none"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="px-3 py-2 rounded-md border border-slate-200 bg-white"
              >
                <option value="viewer">Viewer</option>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
              <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-medium">
                Send Invite
              </button>
            </form>}
            {invitationService !== 'available' && (
              <p className="border-y border-key-border py-3 text-sm text-key-muted" role="status">
                {invitationService === 'checking' ? 'Checking workspace invitation support…' : 'Workspace invitations are unavailable because this server does not provide the invitations API.'}
              </p>
            )}
            {lastToken && (
              <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 font-mono text-[11px] text-blue-900 break-all">
                Invitation Token: {lastToken}
              </div>
            )}
            {invitations.length > 0 && (
              <div className="text-[11px] text-slate-500">
                {invitations.length} invitation(s) issued in this workspace.
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-slate-900">Account Data Requests</div>
              <div className="text-slate-500">Personal data export and account deletion are not available on this server yet.</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled
                onClick={handleExportPersonalData}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 text-slate-400 font-medium disabled:cursor-not-allowed"
              >
                Export unavailable
              </button>
              <button
                type="button"
                disabled
                onClick={handleDeleteAccount}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-200 text-slate-500 font-medium disabled:cursor-not-allowed"
              >
                Deletion unavailable
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// 11. MY BUILDS STUDIO
// ============================================================================

function MyBuildsWorkspace({
  builds,
  selectedBuildId,
  onSelectBuild,
  onDeleteBuild,
  onGoToOrchestrator,
  onUpdateBuild,
  onRestoreVersion,
  showToast
}) {
  const [viewMode, setViewMode] = useState('preview');
  const [viewport, setViewport] = useState('desktop');
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('recent');

  const activeBuild = useMemo(
    () => builds.find((build) => build.id === selectedBuildId) || builds[0] || null,
    [builds, selectedBuildId]
  );
  const filteredBuilds = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = builds.filter((build) => {
      const matchesQuery = !query || [
        build.title, build.objective, build.language,
        ...(Array.isArray(build.sourceFiles) ? build.sourceFiles.map((file) => file.path) : [])
      ].some((value) => String(value || '').toLowerCase().includes(query));
      const language = String(build.language || 'html').toLowerCase();
      const matchesType = typeFilter === 'all'
        || (typeFilter === 'multi-file' ? language === 'multi-file' || (build.sourceFiles || []).length > 1 : language === typeFilter);
      return matchesQuery && matchesType;
    });
    return filtered.sort((a, b) => {
      if (sortOrder === 'name') return String(a.title || '').localeCompare(String(b.title || ''));
      if (sortOrder === 'oldest') return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    });
  }, [builds, searchQuery, typeFilter, sortOrder]);

  const sourceFiles = Array.isArray(activeBuild?.sourceFiles) ? activeBuild.sourceFiles : [];
  const activeSourceFile = sourceFiles.find((file) => file.path === selectedFilePath) || sourceFiles[0] || null;
  const sanitizedBuildHtml = useMemo(
    () => (activeBuild ? sanitizeSandboxHtml(activeBuild.htmlDoc) : ''),
    [activeBuild]
  );
  const totalSourceFiles = builds.reduce((sum, build) => sum + (build.sourceFiles?.length || 0), 0);
  const totalVersions = builds.reduce((sum, build) => sum + (build.versions?.length || 0), 0);
  const formatDate = (value) => {
    if (!value) return 'Date unavailable';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  };
  const formatRelativeDate = (value) => {
    if (!value) return 'Not updated yet';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Date unavailable';
    const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
    if (days === 0) return 'Updated today';
    if (days === 1) return 'Updated yesterday';
    if (days < 30) return 'Updated ' + days + ' days ago';
    return 'Updated ' + formatDate(value);
  };
  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadHtml = () => {
    if (!activeBuild) return;
    const blob = new Blob([sanitizedBuildHtml], { type: 'text/html;charset=utf-8' });
    downloadBlob(blob, (activeBuild.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'key-build') + '.html');
    showToast('Downloaded CSP-hardened standalone HTML artifact.', 'success');
  };

  const handleDownloadSourceZip = () => {
    if (!activeBuild || sourceFiles.length === 0) return;
    try {
      const files = sourceFiles.slice();
      if (!files.some((file) => file.path.toLowerCase() === 'index.html')) {
        files.unshift({ path: 'index.html', content: sanitizedBuildHtml, language: 'html' });
      }
      const blob = createZipBlob(files);
      downloadBlob(blob, (activeBuild.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'key-project') + '-source.zip');
      showToast('Exported ' + files.length + ' project files as a ZIP archive.', 'success');
    } catch (error) {
      showToast(error.message || 'Unable to export this project.', 'error');
    }
  };

  const handleCopySource = async () => {
    if (!activeBuild) return;
    const content = viewMode === 'files' ? activeSourceFile?.content : sanitizedBuildHtml;
    if (typeof content !== 'string') return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(content);
      showToast(viewMode === 'files' ? 'Copied project file source.' : 'Copied sanitized HTML source.', 'success');
    } catch (error) {
      showToast(error.message || 'Could not copy source to the clipboard.', 'error');
    }
  };

  const viewportWidthClass = viewport === 'mobile'
    ? 'max-w-[390px]'
    : viewport === 'tablet'
      ? 'max-w-[768px]'
      : 'w-full';
  const tabClass = (mode) => 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition '
    + (viewMode === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900');

  return (
    <div className="key-builds space-y-4 min-w-0">
      <SectionHeader
        title="My Builds"
        subtitle="Your generated apps and deliverables, with live previews, editable project source, exports and version history."
        action={
          <button
            type="button"
            onClick={onGoToOrchestrator}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Build New App</span>
          </button>
        }
      />

      <div className="key-builds__overview flex flex-wrap items-start gap-x-8 gap-y-3 border-y border-slate-200 py-3">
        {[
          { label: 'Saved builds', value: builds.length, detail: 'Across this workspace' },
          { label: 'Project files', value: totalSourceFiles, detail: 'Source files available' },
          { label: 'Saved versions', value: totalVersions, detail: 'Version snapshots' },
          { label: 'Current selection', value: activeBuild ? 'v' + (activeBuild.currentVersion || 1) : '—', detail: activeBuild ? activeBuild.title : 'Choose a build to inspect' }
        ].map((item) => (
          <div key={item.label} className="key-builds__metric min-w-[120px] max-w-[260px]">
            <div className="text-xs text-slate-500">{item.label}</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-900 tabular-nums"><span className="truncate">{item.value}</span><span className="text-xs font-normal text-slate-500">{item.detail}</span></div>
          </div>
        ))}
      </div>

      {builds.length === 0 ? (
        <div className="key-builds__empty rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 sm:py-16 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
            <Box className="h-5 w-5" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Your workspace is ready for its first build</h2>
            <p className="text-sm leading-relaxed text-slate-500">
              Describe an app, website or deliverable in Orchestrator. Completed builds will appear here with a preview, source files and recoverable versions.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToOrchestrator}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Open Orchestrator
          </button>
        </div>
      ) : (
        <>
          <div className="key-builds__toolbar flex flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Search builds and source files"
                placeholder="Search builds, objectives or source files…"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:ring-2 focus:ring-slate-100"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'All builds' },
                { id: 'html', label: 'HTML' },
                { id: 'react', label: 'React' },
                { id: 'multi-file', label: 'Multi-file' }
              ].map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  aria-pressed={typeFilter === filter.id}
                  onClick={() => setTypeFilter(filter.id)}
                  className={'rounded-lg px-2.5 py-2 text-[11px] font-medium transition '
                    + (typeFilter === filter.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900')}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <label className="flex shrink-0 items-center gap-2 text-[11px] text-slate-500">
              <span>Sort</span>
              <select
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
                aria-label="Sort builds"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 outline-none focus:border-slate-400"
              >
                <option value="recent">Recently updated</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start min-w-0">
            <aside className="key-builds__library lg:col-span-3 rounded-2xl border border-slate-200/80 bg-white p-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2 px-2 py-2">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Build library</div>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 tabular-nums">{filteredBuilds.length}/{builds.length}</span>
              </div>
              <div className="key-builds__list space-y-1.5 lg:max-h-[680px] lg:overflow-y-auto">
                {filteredBuilds.length === 0 ? (
                  <div className="px-3 py-8 text-center">
                    <Search className="mx-auto h-4 w-4 text-slate-400" />
                    <p className="mt-2 text-xs font-medium text-slate-700">No matching builds</p>
                    <p className="mt-1 text-[10.5px] text-slate-500">Try another search or file type.</p>
                    <button type="button" onClick={() => { setSearchQuery(''); setTypeFilter('all'); }} className="mt-3 text-[11px] font-semibold text-slate-700 underline underline-offset-2">Clear filters</button>
                  </div>
                ) : filteredBuilds.map((build) => {
                  const isSelected = activeBuild?.id === build.id;
                  const updated = build.updatedAt || build.createdAt;
                  return (
                    <div
                      key={build.id}
                      className={'key-builds__item rounded-xl border p-2.5 transition '
                        + (isSelected ? 'border-slate-300 bg-slate-50' : 'border-transparent hover:border-slate-200 hover:bg-slate-50/80')}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectBuild(build.id)}
                          aria-pressed={isSelected}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-slate-900">{build.title}</span>
                            {isSelected && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-700" aria-label="Selected" />}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                            <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 uppercase tracking-wide">{build.language || 'html'}</span>
                            <span>v{build.currentVersion || 1}</span>
                            {(build.sourceFiles || []).length > 0 && <span>{build.sourceFiles.length} files</span>}
                          </div>
                          <div className="mt-1.5 text-[10px] text-slate-400">{formatRelativeDate(updated)}</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('Archive "' + build.title + '" from My Builds? You can no longer open it from this workspace list.')) onDeleteBuild(build.id);
                          }}
                          className="shrink-0 rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                          title="Archive build"
                          aria-label={'Archive ' + build.title}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>

            {activeBuild && (
              <section className="key-builds__detail lg:col-span-9 min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
                <div className="border-b border-slate-200/80 bg-white px-3.5 py-3 sm:px-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="max-w-full truncate text-sm font-semibold tracking-tight text-slate-900">{activeBuild.title}</h2>
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-mono text-slate-600">v{activeBuild.currentVersion || 1}</span>
                        {activeBuild.localOnly && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">Local snapshot</span>}
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{activeBuild.objective || 'No objective description was saved for this build.'}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                        <span>Created {formatDate(activeBuild.createdAt)}</span>
                        <span>{formatRelativeDate(activeBuild.updatedAt || activeBuild.createdAt)}</span>
                        <span>{sourceFiles.length} source files</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateBuild(activeBuild.id)}
                        title="Update this build"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Update build
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-[11px]">
                    <button type="button" onClick={() => setViewMode('preview')} aria-pressed={viewMode === 'preview'} className={tabClass('preview')}>
                      <Eye className="h-3.5 w-3.5" /><span>Live Preview</span>
                    </button>
                    <button type="button" onClick={() => setViewMode('code')} aria-pressed={viewMode === 'code'} className={tabClass('code')}>
                      <Code2 className="h-3.5 w-3.5" /><span>HTML source</span>
                    </button>
                    {sourceFiles.length > 0 && (
                      <button type="button" onClick={() => setViewMode('files')} aria-pressed={viewMode === 'files'} className={tabClass('files')}>
                        <FileText className="h-3.5 w-3.5" /><span>Project Files ({sourceFiles.length})</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {viewMode === 'preview' && (
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-slate-600">
                        <button type="button" onClick={() => setViewport('desktop')} aria-pressed={viewport === 'desktop'} aria-label="Desktop preview width" title="Desktop" className={'rounded-md p-1.5 ' + (viewport === 'desktop' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100')}>
                          <Monitor className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setViewport('tablet')} aria-pressed={viewport === 'tablet'} aria-label="Tablet preview width" title="Tablet" className={'rounded-md p-1.5 ' + (viewport === 'tablet' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100')}>
                          <Tablet className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setViewport('mobile')} aria-pressed={viewport === 'mobile'} aria-label="Mobile preview width" title="Mobile" className={'rounded-md p-1.5 ' + (viewport === 'mobile' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100')}>
                          <Smartphone className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100" title="Reload preview" aria-label="Reload preview">
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={handleCopySource} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100">
                      <Copy className="h-3.5 w-3.5" /><span>Copy source</span>
                    </button>
                    <button type="button" onClick={handleDownloadHtml} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800">
                      <Download className="h-3.5 w-3.5" /><span>HTML</span>
                    </button>
                    {sourceFiles.length > 0 && (
                      <button type="button" onClick={handleDownloadSourceZip} className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-600">
                        <Download className="h-3.5 w-3.5" /><span>Export .zip</span>
                      </button>
                    )}
                  </div>
                </div>

                {viewMode === 'preview' ? (
                  <div className="key-builds__preview-stage flex min-h-[420px] justify-center bg-slate-100/80 p-2.5 sm:min-h-[560px] sm:p-4">
                    <div className={viewportWidthClass + ' w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-[max-width] duration-200'}>
                      <iframe
                        key={activeBuild.id + '-' + refreshKey}
                        title={activeBuild.title + ' preview'}
                        srcDoc={sanitizedBuildHtml}
                        sandbox="allow-scripts allow-forms allow-modals"
                        className="block h-[420px] w-full border-0 bg-white sm:h-[560px]"
                      />
                    </div>
                  </div>
                ) : viewMode === 'files' && sourceFiles.length > 0 ? (
                  <div className="grid min-h-[420px] grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
                    <div className="max-h-[220px] space-y-1 overflow-y-auto border-b border-slate-200 p-2 md:max-h-[560px] md:border-b-0 md:border-r">
                      {sourceFiles.map((file) => (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() => setSelectedFilePath(file.path)}
                          aria-pressed={activeSourceFile?.path === file.path}
                          className={'w-full break-all rounded-lg px-2.5 py-2 text-left text-[11px] font-mono transition '
                            + (activeSourceFile?.path === file.path ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}
                        >
                          {file.path}
                        </button>
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="border-b border-slate-200 px-3 py-2 text-[11px] font-mono text-slate-500">{activeSourceFile?.path || 'Select a project file'}</div>
                      <pre className="max-h-[520px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100"><code>{activeSourceFile?.content || ''}</code></pre>
                    </div>
                  </div>
                ) : (
                  <pre className="max-h-[620px] min-h-[420px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100"><code>{sanitizedBuildHtml}</code></pre>
                )}

                {(activeBuild.versions || []).length > 0 && (
                  <div className="border-t border-slate-200 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">Version history</h3>
                        <p className="mt-0.5 text-[10px] text-slate-500">Restore creates a new version; existing history remains intact.</p>
                      </div>
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-mono text-slate-600">Current · v{activeBuild.currentVersion || 1}</span>
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {(activeBuild.versions || []).slice(0, 8).map((version) => (
                        <div key={version.id || version.version} className="flex flex-col gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-slate-800">Version {version.version}{version.version === (activeBuild.currentVersion || 1) ? ' · Current' : ''}</div>
                            <div className="truncate text-[10px] text-slate-500">{version.changeSummary || version.changeRequest || 'Saved build version'}</div>
                            {version.createdAt && <div className="mt-0.5 text-[10px] text-slate-400">{formatDate(version.createdAt)}</div>}
                          </div>
                          {version.version !== (activeBuild.currentVersion || 1) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm('Restore version ' + version.version + '? This will create a new current version and keep the existing history.')) onRestoreVersion(activeBuild.id, version.version);
                              }}
                              className="shrink-0 self-start rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-700 transition hover:bg-slate-100 sm:self-center"
                            >
                              Restore version
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// 12. PROVIDERS & MODELS STUDIO
// ============================================================================

function ProvidersAndIntegrationsStudio({ providers, setProviders, showToast, emitEvent, onOpenVault, onOpenGuide, workspaceId, authUser }) {
  useEffect(() => {
    if (!authUser?.id) return;
    const hasLegacy = providers.some((provider) => provider.encryptedKey && !provider.serverConnectionId);
    if (!hasLegacy) return;
    let alreadyNotified = false;
    try {
      alreadyNotified = localStorage.getItem('key_legacy_provider_cleanup_v1') === '1';
      localStorage.removeItem('key_vault_master_jwk_v1');
      localStorage.setItem('key_legacy_provider_cleanup_v1', '1');
    } catch {
      // Provider credentials are still removed from React state below.
    }
    if (!alreadyNotified) {
      showToast('Legacy browser-stored provider keys were cleared. Reconnect providers to create temporary sessions.', 'info');
    }
    setProviders((previous) => previous.map((provider) =>
      provider.encryptedKey && !provider.serverConnectionId
        ? { ...provider, encryptedKey: null, enabled: false, status: 'needs_reconnect', maskedKey: 'Reconnect provider session' }
        : provider
    ));
  }, [authUser?.id, providers, setProviders, showToast]);

  useEffect(() => {
    if (!authUser?.id || !workspaceId) return undefined;
    let cancelled = false;
    fetch(`/api/v1/providers?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' })
      .then(readProviderApiResponse)
      .then((data) => {
        if (cancelled) return;
        setProviders((previous) => reconcileServerProviders(previous, data.connections));
      })
      .catch((err) => {
        if (!cancelled) showToast(err.message || 'Unable to load workspace provider connections.', 'error');
      });
    return () => { cancelled = true; };
  }, [authUser?.id, workspaceId, setProviders, showToast]);

  const catalogList = useMemo(() => Object.values(PROVIDER_TEMPLATES), []);
  const [selectedTypeId, setSelectedTypeId] = useState('openai');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [orgIdInput, setOrgIdInput] = useState('');
  const [customModelId, setCustomModelId] = useState('');
  const [customModelTier, setCustomModelTier] = useState('balanced');
  const [testing, setTesting] = useState(false);
  const [discovering, setDiscovering] = useState(false);

  const selectedTemplate = PROVIDER_TEMPLATES[selectedTypeId] || catalogList[0];
  const connectedProvider = useMemo(
    () => providers.find((p) => p.typeId === selectedTemplate.id) || null,
    [providers, selectedTemplate.id]
  );

  useEffect(() => {
    setApiKeyInput('');
    setBaseUrlInput(connectedProvider?.baseUrl || selectedTemplate.defaultBaseUrl);
    setOrgIdInput(connectedProvider?.organizationId || '');
  }, [selectedTemplate.id, connectedProvider?.id]);

  const filteredCatalog = useMemo(() => {
    return catalogList.filter((tpl) => {
      if (categoryFilter === 'connected') {
        const match = providers.find((p) => p.typeId === tpl.id);
        if (!match || !match.enabled) return false;
      } else if (categoryFilter !== 'all' && tpl.category !== categoryFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          tpl.name.toLowerCase().includes(q) ||
          tpl.id.toLowerCase().includes(q) ||
          tpl.protocol.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [catalogList, categoryFilter, search, providers]);

  const activeModelsList = connectedProvider?.models || selectedTemplate.models || [];

  const handleSaveAndVerify = async (e) => {
    e.preventDefault();
    if (!authUser || !workspaceId) {
      showToast('Sign in to connect a provider session.', 'info');
      return;
    }
    setTesting(true);
    try {
      const apiKey = apiKeyInput.trim();
      if (!apiKey && !connectedProvider?.serverConnectionId) {
        throw new Error('Enter an API key before saving this provider.');
      }
      if (!apiKey && connectedProvider?.serverConnectionId && (connectedProvider.status === 'disabled' || (connectedProvider.status === 'needs_reconnect' && !connectedProvider.credentialExpiresAt))) {
        throw new Error('This provider session is expired or disabled. Enter your API key again to reconnect.');
      }
      let response;
      if (connectedProvider?.serverConnectionId && !apiKey) {
        response = await fetch(`/api/v1/providers/${encodeURIComponent(connectedProvider.serverConnectionId)}/enable`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId })
        });
      } else if (connectedProvider?.serverConnectionId) {
        response = await fetch(`/api/v1/providers/${encodeURIComponent(connectedProvider.serverConnectionId)}/reconnect`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, apiKey })
        });
      } else {
        response = await fetch('/api/v1/providers', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId, provider: selectedTemplate.id, displayName: selectedTemplate.name,
            apiKey, organizationId: orgIdInput.trim() || null
          })
        });
      }
      const saved = await readProviderApiResponse(response);
      setApiKeyInput('');
      try {
        const probe = await ProviderAdapter.testConnection(mapServerProvider(saved.connection, connectedProvider));
        const connection = probe.connection || saved.connection;
        setProviders((previous) => upsertServerProvider(previous, connection));
        emitEvent?.({
          type: 'provider_verified',
          title: `${selectedTemplate.name} validated and activated`,
          detail: `Provider model endpoint responded in ${probe.latencyMs}ms.`
        });
        showToast(`${selectedTemplate.name} validated and activated.`, 'success');
      } catch (validationError) {
        setProviders((previous) => upsertServerProvider(previous, validationError.data?.connection || saved.connection));
        showToast(`Provider session created, but validation failed: ${validationError.message}`, 'error');
      }
    } catch (err) {
      setApiKeyInput('');
      showToast(err.message || 'Unable to save provider credential.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleDiscoverModels = async () => {
    if (!connectedProvider) {
      showToast('Connect and verify this provider first to discover live models.', 'info');
      return;
    }
    setDiscovering(true);
    try {
      const discovered = await ProviderAdapter.discoverModels(connectedProvider);
      if (discovered.length > 0) {
        setProviders((prev) =>
          prev.map((p) => (p.id === connectedProvider.id ? { ...p, models: discovered } : p))
        );
        showToast(`Discovered ${discovered.length} models from ${selectedTemplate.name}.`, 'success');
      }
    } catch (err) {
      showToast(err.message || 'Model discovery failed for this endpoint.', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const handleToggleProvider = async () => {
    if (!connectedProvider) return;
    if (connectedProvider.serverConnectionId) {
      try {
        const action = connectedProvider.enabled ? 'disable' : 'enable';
        const response = await fetch(`/api/v1/providers/${encodeURIComponent(connectedProvider.serverConnectionId)}/${action}`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId })
        });
        const data = await readProviderApiResponse(response);
        setProviders((previous) => upsertServerProvider(previous, data.connection));
        showToast(action === 'disable' ? 'Provider disabled.' : 'Provider re-enabled; validation is still required.', 'info');
      } catch (err) {
        showToast(err.message || 'Unable to update provider status.', 'error');
      }
      return;
    }
    setProviders((prev) =>
      prev.map((p) => (p.id === connectedProvider.id ? { ...p, enabled: !p.enabled } : p))
    );
  };

  const handleToggleModel = (modelId) => {
    if (!connectedProvider) {
      showToast('Connect and verify this provider before changing model availability.', 'info');
      return;
    }
    setProviders((prev) =>
      prev.map((p) =>
        p.id === connectedProvider.id
          ? {
              ...p,
              models: (p.models || []).map((m) =>
                m.id === modelId ? { ...m, enabled: m.enabled === false } : m
              )
            }
          : p
      )
    );
  };

  const handleAddCustomModel = (e) => {
    e.preventDefault();
    if (!connectedProvider?.serverConnectionId) {
      showToast('Connect and verify this provider before adding a model ID.', 'info');
      return;
    }
    const id = customModelId.trim();
    if (!id) return;
    if ((connectedProvider.models || []).some((model) => model.id === id)) {
      showToast(`"${id}" is already in this provider's model list.`, 'info');
      return;
    }
    const newModel = {
      id,
      name: id,
      tier: customModelTier,
      capabilities: ['reasoning', 'coding', 'analysis', 'synthesis'],
      contextWindow: 128000,
      enabled: true
    };
    if (!connectedProvider) {
      setProviders((prev) => [
        ...prev,
        {
          id: `prov-${selectedTemplate.id}-${Date.now()}`,
          typeId: selectedTemplate.id,
          name: selectedTemplate.name,
          baseUrl: selectedTemplate.defaultBaseUrl,
          organizationId: null,
          encryptedKey: null,
          maskedKey: selectedTemplate.supportsZeroKeyRuntime ? 'Local / Runtime' : 'Needs API Key',
          enabled: true,
          status: selectedTemplate.supportsZeroKeyRuntime ? 'connected' : 'configured',
          models: [...selectedTemplate.models.map((m) => ({ ...m, enabled: true })), newModel]
        }
      ]);
    } else {
      setProviders((prev) =>
        prev.map((p) =>
          p.id === connectedProvider.id
            ? { ...p, models: [...(p.models || []), newModel] }
            : p
        )
      );
    }
    setCustomModelId('');
    showToast(`Added "${id}" to this browser's ${selectedTemplate.name} model preferences.`, 'success');
  };

  const handleDisconnect = async () => {
    if (!connectedProvider) return;
    if (connectedProvider.serverConnectionId) {
      try {
        const response = await fetch(
          `/api/v1/providers/${encodeURIComponent(connectedProvider.serverConnectionId)}?workspaceId=${encodeURIComponent(workspaceId)}`,
          { method: 'DELETE', credentials: 'include' }
        );
        if (!response.ok && response.status !== 204) await readProviderApiResponse(response);
      } catch (err) {
        showToast(err.message || 'Unable to delete provider credential.', 'error');
        return;
      }
    }
    setProviders((prev) => prev.filter((p) => p.id !== connectedProvider.id));
    showToast(`Removed ${selectedTemplate.name} and deleted its temporary credential session.`, 'info');
  };

  const filterTabs = [
    { id: 'all', label: 'All integrations' },
    { id: 'connected', label: 'Connected' },
    { id: 'model_provider', label: 'Model APIs' },
    { id: 'local_model', label: 'Local runtimes' },
    { id: 'coding_agent', label: 'Coding agents' },
    { id: 'agent_platform', label: 'Agent platforms' }
  ];
  const connectedCount = providers.filter((provider) => provider.enabled && ['connected', 'tested'].includes(provider.status)).length;
  const modelCount = providers.reduce((total, provider) => total + (provider.models || []).filter((model) => model.enabled !== false).length, 0);

  return (
    <section className="key-integrations space-y-5 min-w-0">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Workspace settings / integrations</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Providers & runtimes</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Connect the models and agent tools you already use. Provider keys are held in renewable 24-hour sessions and are not stored in PostgreSQL.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={onOpenGuide} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"><CircleHelp className="h-4 w-4 text-slate-500" /> Connection guide</button><button type="button" onClick={onOpenVault} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"><Key className="h-4 w-4 text-slate-500" /> Provider sessions</button></div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Integration status">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-medium text-slate-500">Connected integrations</div><div className="mt-2 flex items-baseline gap-2"><span className="text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">{connectedCount}</span><span className="text-xs text-slate-500">of {catalogList.length} available</span></div></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-medium text-slate-500">Available models</div><div className="mt-2 flex items-baseline gap-2"><span className="text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">{modelCount}</span><span className="text-xs text-slate-500">enabled across connections</span></div></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-medium text-slate-500">Credential handling</div><div className="mt-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Temporary provider sessions</div><p className="mt-1 text-xs text-slate-500">API keys are never returned to the browser or written to PostgreSQL.</p></div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid min-w-0 grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="min-w-0 border-b border-slate-200 bg-slate-50/70 lg:border-b-0 lg:border-r">
            <div className="border-b border-slate-200 p-4">
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search integrations" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-2 focus:ring-slate-100" /></div>
              <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:flex-wrap">{filterTabs.map((tab) => <button key={tab.id} type="button" onClick={() => setCategoryFilter(tab.id)} className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${categoryFilter === tab.id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'}`}>{tab.label}</button>)}</div>
            </div>
            <div className="max-h-[620px] space-y-1 overflow-y-auto p-2">
              {filteredCatalog.map((tpl) => {
                const conn = providers.find((provider) => provider.typeId === tpl.id);
                const selected = tpl.id === selectedTemplate.id;
                const healthy = conn && conn.enabled && ['connected', 'tested'].includes(conn.status);
                const count = conn ? (conn.models || []).filter((model) => model.enabled !== false).length : tpl.models.length;
                return <button key={tpl.id} type="button" onClick={() => setSelectedTypeId(tpl.id)} aria-current={selected ? 'true' : undefined} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${selected ? 'border-slate-300 bg-white shadow-sm ring-1 ring-slate-200' : 'border-transparent hover:border-slate-200 hover:bg-white'}`}>
                  <ProviderBrandLogo typeId={tpl.id} size="md" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{tpl.name}</span><span className="mt-0.5 block text-[11px] text-slate-500">{count} model{count === 1 ? '' : 's'} · {tpl.type === 'agent_runtime' ? 'Agent runtime' : tpl.type === 'local' ? 'Local runtime' : 'Cloud provider'}</span></span>
                  {healthy ? <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Connected</span> : conn ? <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">Paused</span> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
                </button>;
              })}
              {filteredCatalog.length === 0 && <div className="px-3 py-8 text-center text-xs text-slate-500">No integrations match this search.</div>}
            </div>
          </aside>

          <main className="min-w-0 p-4 sm:p-6">
            <form onSubmit={handleSaveAndVerify} className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3"><ProviderBrandLogo typeId={selectedTemplate.id} size="lg" /><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold tracking-tight text-slate-950">{selectedTemplate.name}</h2><span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600">{selectedTemplate.protocol}</span></div><p className="mt-1 max-w-xl text-xs leading-5 text-slate-500">{selectedTemplate.description}</p></div></div>
                <a href={selectedTemplate.docsUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50">Official docs <ArrowUpRight className="h-3.5 w-3.5" /></a>
              </div>
              {connectedProvider && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3"><div className="flex items-center gap-2 text-xs"><span className="h-2 w-2 rounded-full bg-emerald-500" /><span className="font-semibold text-emerald-900">{connectedProvider.status === 'needs_reconnect' ? 'Reconnect required' : connectedProvider.enabled ? 'Connection enabled' : 'Connection paused'}</span>{connectedProvider.lastLatencyMs != null && <span className="text-emerald-800/70">{connectedProvider.lastLatencyMs} ms last check</span>}{connectedProvider.credentialExpiresAt && <span className="text-emerald-800/70">Session renews while active · expires {new Date(connectedProvider.credentialExpiresAt).toLocaleString()}</span>}</div><div className="flex items-center gap-2"><button type="button" onClick={handleToggleProvider} disabled={connectedProvider.status === 'needs_reconnect'} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50">{connectedProvider.enabled ? 'Pause connection' : 'Enable connection'}</button><button type="button" onClick={handleDisconnect} className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100">Disconnect</button></div></div>}
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2">
                <div className="sm:col-span-2"><div className="text-xs font-semibold text-slate-900">Connection credentials</div><p className="mt-1 text-[11px] leading-5 text-slate-500">Use your own provider account and credentials. K.E.Y. does not pool or share provider quotas.</p></div>
                <label className="block min-w-0 text-xs font-medium text-slate-700 sm:col-span-2">API key<input type="password" autoComplete="off" value={apiKeyInput} onChange={(event) => setApiKeyInput(event.target.value)} placeholder={connectedProvider?.maskedKey ? `Session status · ${connectedProvider.maskedKey}` : selectedTemplate.supportsZeroKeyRuntime ? 'Optional for this local runtime' : 'Paste your provider API key'} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100" /><span className="mt-1.5 block text-[10px] font-normal leading-5 text-slate-500">Sent to the K.E.Y. backend and placed in a volatile 24-hour credential session. The key is not written to PostgreSQL or browser storage.</span></label>
                <label className="block min-w-0 text-xs font-medium text-slate-700">Provider endpoint<input type="url" required readOnly value={baseUrlInput} onChange={(event) => setBaseUrlInput(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 font-mono text-[11px] text-slate-600 outline-none" /></label>
                {selectedTemplate.id === 'openai' && <label className="block min-w-0 text-xs font-medium text-slate-700">Organization ID <span className="font-normal text-slate-400">(optional)</span><input type="text" value={orgIdInput} onChange={(event) => setOrgIdInput(event.target.value)} placeholder="org-..." className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 outline-none focus:border-slate-400" /></label>}
                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2"><span className="text-[10px] text-slate-500">Credentials are scoped to this workspace.</span><div className="flex flex-wrap items-center gap-2">{selectedTemplate.supportsDiscovery && <button type="button" disabled={discovering} onClick={handleDiscoverModels} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50">{discovering ? 'Discovering…' : 'Discover models'}</button>}<button type="submit" disabled={testing} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50">{testing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}{testing ? 'Validating & saving…' : connectedProvider?.status === 'needs_reconnect' || connectedProvider?.status === 'disabled' ? 'Reconnect provider' : connectedProvider ? 'Update provider session' : 'Connect provider'}</button></div></div>
              </div>
            </form>
            <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3"><div><h3 className="text-sm font-semibold text-slate-900">Model availability</h3><p className="mt-0.5 text-[11px] text-slate-500">{activeModelsList.length} suggested or discovered models. Availability preferences are stored in this browser and used for agent assignments.</p></div><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{activeModelsList.filter((model) => model.enabled !== false).length} available</span></div>
              <div className="divide-y divide-slate-100">{activeModelsList.map((model) => {const enabled = model.enabled !== false;return <div key={model.id} className="flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-slate-50/70"><div className="min-w-0 flex-1"><div className="truncate font-mono text-xs font-semibold text-slate-900">{model.id}</div><div className="mt-1 text-[10px] text-slate-500">{model.name || 'Custom model'} · {model.contextWindow ? `${Math.round(model.contextWindow / 1024)}k context` : 'Context not reported'}</div></div><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">{model.tier || 'custom'}</span>{connectedProvider?.serverConnectionId ? <button type="button" onClick={() => handleToggleModel(model.id)} aria-pressed={enabled} className={`min-h-9 min-w-[88px] rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold transition ${enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500'}`}>{enabled ? 'Available' : 'Hidden'}</button> : <span className="text-[10px] text-slate-500">Suggested · connect to configure</span>}</div>;})}{activeModelsList.length === 0 && <div className="px-4 py-7 text-center text-xs text-slate-500">No models listed yet. Connect this provider and use model discovery where supported.</div>}</div>
              {connectedProvider?.serverConnectionId && <form onSubmit={handleAddCustomModel} className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/70 p-3"><label className="sr-only" htmlFor="custom-provider-model-id">Custom model ID</label><input id="custom-provider-model-id" type="text" value={customModelId} onChange={(event) => setCustomModelId(event.target.value)} placeholder="Add a custom model ID…" className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-slate-400" /><label className="sr-only" htmlFor="custom-provider-model-tier">Model preference</label><select id="custom-provider-model-tier" value={customModelTier} onChange={(event) => setCustomModelTier(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700"><option value="fast">Fast</option><option value="balanced">Balanced</option><option value="frontier">Frontier</option></select><button type="submit" className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100">Add model</button></form>}
            </section>
          </main>
        </div>
      </div>
    </section>
  );

}

// ============================================================================
// 13. BYOK PROVIDER VAULT MODAL & COMMAND PALETTE MODAL
// ============================================================================

function ProviderVaultModal({ isOpen, onClose, providers, setProviders, showToast, sessionMetrics, workspaceId, authUser }) {
  const [selectedTypeId, setSelectedTypeId] = useState('openai');
  const [keyInput, setKeyInput] = useState('');
  const [probing, setProbing] = useState(false);
  const dialogRef = useDialogKeyboard(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) setKeyInput('');
  }, [isOpen]);

  useEffect(() => {
    if (!authUser?.id) return;
    const hasLegacy = providers.some((provider) => provider.encryptedKey && !provider.serverConnectionId);
    if (!hasLegacy) return;
    let alreadyNotified = false;
    try {
      alreadyNotified = localStorage.getItem('key_legacy_provider_cleanup_v1') === '1';
      localStorage.removeItem('key_vault_master_jwk_v1');
      localStorage.setItem('key_legacy_provider_cleanup_v1', '1');
    } catch {
      // Provider credentials are still removed from React state below.
    }
    if (!alreadyNotified) {
      showToast('Legacy browser-stored provider keys were cleared. Reconnect providers to create temporary sessions.', 'info');
    }
    setProviders((previous) => previous.map((provider) =>
      provider.encryptedKey && !provider.serverConnectionId
        ? { ...provider, encryptedKey: null, enabled: false, status: 'needs_reconnect', maskedKey: 'Reconnect provider session' }
        : provider
    ));
  }, [authUser?.id, providers, setProviders, showToast]);

  useEffect(() => {
    if (!isOpen || !authUser || !workspaceId) return undefined;
    let cancelled = false;
    fetch(`/api/v1/providers?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' })
      .then(readProviderApiResponse)
      .then((data) => {
        if (cancelled) return;
        setProviders((previous) => reconcileServerProviders(previous, data.connections));
      })
      .catch((err) => {
        if (!cancelled) showToast(err.message || 'Unable to load workspace provider connections.', 'error');
      });
    return () => { cancelled = true; };
  }, [isOpen, authUser?.id, workspaceId, setProviders, showToast]);

  if (!isOpen) return null;

  const quickTypes = ['openai', 'anthropic', 'gemini', 'deepseek', 'groq', 'mistral'];
  const activeTpl = PROVIDER_TEMPLATES[selectedTypeId] || PROVIDER_TEMPLATES.openai;
  const existing = providers.find((p) => p.typeId === activeTpl.id);

  const handleQuickSave = async (e) => {
    e.preventDefault();
    if (!authUser || !workspaceId) {
      showToast('Sign in to connect a provider session.', 'info');
      return;
    }
    if (!keyInput.trim() && !existing?.serverConnectionId) {
      showToast('Enter a provider API key first.', 'error');
      return;
    }
    if (!keyInput.trim() && existing?.serverConnectionId && (existing.status === 'disabled' || (existing.status === 'needs_reconnect' && !existing.credentialExpiresAt))) {
      showToast('This provider session is expired or disabled. Enter your API key again to reconnect.', 'error');
      return;
    }
    setProbing(true);
    try {
      let response;
      if (existing?.serverConnectionId && !keyInput.trim()) {
        response = await fetch(`/api/v1/providers/${encodeURIComponent(existing.serverConnectionId)}/enable`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId })
        });
      } else if (existing?.serverConnectionId) {
        response = await fetch(`/api/v1/providers/${encodeURIComponent(existing.serverConnectionId)}/reconnect`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, apiKey: keyInput.trim() })
        });
      } else {
        response = await fetch('/api/v1/providers', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId, provider: activeTpl.id, displayName: activeTpl.name, apiKey: keyInput.trim() })
        });
      }
      const saved = await readProviderApiResponse(response);
      setKeyInput('');
      try {
        const probe = await ProviderAdapter.testConnection(mapServerProvider(saved.connection, existing));
        setProviders((previous) => upsertServerProvider(previous, probe.connection || saved.connection));
        showToast(`${activeTpl.name} validated and activated.`, 'success');
      } catch (validationError) {
        setProviders((previous) => upsertServerProvider(previous, validationError.data?.connection || saved.connection));
        showToast(`Provider session created, but validation failed: ${validationError.message}`, 'error');
      }
    } catch (err) {
      setKeyInput('');
      showToast(err.message || 'Unable to store provider credential.', 'error');
    } finally {
      setProbing(false);
    }
  };

  return (
    <div
      className="key-auth-overlay fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="key-modal-panel w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-surface bg-slate-900/95 border border-slate-800 p-4 sm:p-5 text-slate-900 shadow-xl space-y-4"
        role="dialog"
        aria-modal="true"
        aria-label="Provider credential session"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-400 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Provider credential session</h2>
              <p className="text-[11px] text-slate-400">Volatile broker · 24-hour sliding expiry</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900" aria-label="Close provider credential session">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickTypes.map((tid) => {
            const tpl = PROVIDER_TEMPLATES[tid];
            const conn = providers.find((p) => p.typeId === tid && p.enabled);
            return (
              <button
                key={tid}
                type="button"
                onClick={() => {
                  setSelectedTypeId(tid);
                  setKeyInput('');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
                  selectedTypeId === tid
                    ? 'bg-blue-600/20 border-blue-500/50 text-blue-800'
                    : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-900'
                }`}
              >
                <span>{tpl.name}</span>
                {conn && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleQuickSave} className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ProviderBrandLogo typeId={activeTpl.id} size="sm" />
              <div>
                <div className="font-semibold text-slate-900">{activeTpl.name}</div>
                <div className="font-mono text-[10.5px] text-slate-400">
                  {existing?.maskedKey || 'Not configured'}
                </div>
              </div>
            </div>
            {existing && sessionMetrics[existing.id] && (
              <div className="text-right font-mono text-[10.5px] text-slate-400 tabular-nums">
                <div>{sessionMetrics[existing.id].tokens.toLocaleString()} reported tok</div>
                <div>{sessionMetrics[existing.id].reportedTasks}/{sessionMetrics[existing.id].totalTasks} tasks reported usage</div>
                <div>{sessionMetrics[existing.id].costKnown ? '$' + sessionMetrics[existing.id].cost.toFixed(4) : 'Cost unknown'}</div>
              </div>
            )}
          </div>

          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder={
              activeTpl.supportsZeroKeyRuntime
                ? 'Optional key for a configured local runtime'
                : 'Paste API key (sk-... / AIza... / sk-ant-...)'
            }
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-900 font-mono text-xs focus:border-blue-500 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2">
            {existing ? (
              <button
                type="button"
                onClick={async () => {
                  if (existing.serverConnectionId) {
                    try {
                      const response = await fetch(`/api/v1/providers/${encodeURIComponent(existing.serverConnectionId)}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE', credentials: 'include' });
                      if (!response.ok && response.status !== 204) await readProviderApiResponse(response);
                    } catch (err) {
                      showToast(err.message || 'Unable to delete provider credential.', 'error');
                      return;
                    }
                  }
                  setProviders((prev) => prev.filter((p) => p.id !== existing.id));
                  showToast(`Removed ${activeTpl.name} and deleted its temporary credential session.`, 'info');
                }}
                className="text-rose-400 hover:underline text-[11px]"
              >
                Delete Key
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">Held in volatile server memory only · not stored in the database</span>
            )}

            <button
              type="submit"
              disabled={probing}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition disabled:opacity-50"
            >
              {probing ? 'Saving...' : 'Save Securely'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CommandPaletteModal({
  isOpen,
  onClose,
  navItems,
  onNavigate,
  projects,
  onSelectProject,
  onOpenVault,
  onNewChat
}) {
  const [query, setQuery] = useState('');
  const dialogRef = useDialogKeyboard(isOpen, onClose);

  if (!isOpen) return null;

  const normalizedQuery = query.trim().toLowerCase();
  const matchesQuery = (label) => !normalizedQuery || label.toLowerCase().includes(normalizedQuery);
  const filteredNav = navItems.filter((item) => matchesQuery(item.label));
  const filteredProjects = projects.filter((project) => matchesQuery(project.name));
  const showNewChat = matchesQuery('New Orchestration Chat');
  const showProviderSessions = matchesQuery('Open provider sessions');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-start justify-center pt-20 p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md max-h-[90dvh] bg-white shadow-xl rounded-surface border border-key-border overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search pages, projects, and actions"
            placeholder="Search pages, projects, and actions…"
            className="flex-1 bg-transparent text-xs text-slate-900 focus:outline-none"
          />
          <kbd className="font-mono text-[10px] text-slate-400">ESC</kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-1 text-xs">
          {showNewChat && <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="w-full text-left px-3 py-2 rounded-lg hover:bg-blue-50 text-blue-700 font-medium flex items-center gap-2"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Orchestration Chat</span>
          </button>}
          {showProviderSessions && <button
            type="button"
            onClick={() => {
              onOpenVault();
              onClose();
            }}
            className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 text-slate-800 font-medium flex items-center gap-2"
          >
            <Key className="w-3.5 h-3.5 text-slate-500" />
            <span>Open provider sessions</span>
          </button>}

          {filteredNav.length > 0 && <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">Pages</div>}
          {filteredNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-slate-100 text-slate-700 flex items-center gap-2"
              >
                <Icon className="w-3.5 h-3.5 text-slate-400" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {filteredProjects.length > 0 && (
            <>
              <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">Projects</div>
              {filteredProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(p.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-slate-100 text-slate-700 flex items-center gap-2"
                >
                  <Folder className="w-3.5 h-3.5 text-slate-400" />
                  <span className="truncate">{p.name}</span>
                </button>
              ))}
            </>
          )}
          {filteredNav.length === 0 && filteredProjects.length === 0 && !showNewChat && !showProviderSessions && (
            <p className="px-3 py-6 text-center text-xs text-slate-500" role="status">No pages, projects, or actions match “{query}”.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 14. PASSWORD AUTH, 18+ GATE & LEGAL CONSENT MODAL
// ============================================================================

function AuthAccountModal({ isOpen, onClose, authUser, onAuthSuccess, onOpenLegal, showToast, fullPage = false }) {
  const [mode, setMode] = useState('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [confirmed18Plus, setConfirmed18Plus] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const dialogRef = useDialogKeyboard(isOpen, onClose);

  if (!isOpen) return null;

  const isClientAgeValid = () => {
    if (!dateOfBirth) return false;
    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime())) return false;
    const now = new Date();
    let age = now.getUTCFullYear() - dob.getUTCFullYear();
    const m = now.getUTCMonth() - dob.getUTCMonth();
    if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
    return age >= 18;
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error?.message || 'Invalid email or password. Check your details and try again.');
        return;
      }
      if (!data.user) throw new Error('Authentication succeeded without returning an account profile. Check the session before continuing.');
      onAuthSuccess?.(data.user);
      showToast('Signed in with HttpOnly session cookie.', 'success');
      onClose();
    } catch (error) {
      setErrorMsg(error.message || 'Authentication service unavailable. Ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!confirmed18Plus || !isClientAgeValid()) {
      setErrorMsg('You must be at least 18 years old and provide a valid Date of Birth to register.');
      return;
    }
    if (!acceptedLegal) {
      setErrorMsg('Please review and accept the Terms & Privacy Policy before registering.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: name.trim() || email.split('@')[0],
          email: email.trim(),
          password,
          dateOfBirth,
          termsAccepted: acceptedLegal,
          termsVersion: '2026.1.0'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data?.error?.message ||
          (data?.error?.code === 'AGE_GATE'
            ? 'Registration is unavailable because the 18+ age requirement was not met.'
            : 'Unable to complete registration. Check the details and password requirements, then try again.')
        );
        return;
      }

      // Terms acceptance is validated and persisted atomically by the registration API.
      // Marketing is optional and recorded separately after account creation.
      await fetch('/api/v1/account/consents', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'marketing_communications',
          granted: Boolean(marketingOptIn),
          lawfulBasis: 'consent'
        })
      }).catch(() => {});

      if (!data.user) throw new Error('Registration succeeded without returning an account profile. Check the session before continuing.');
      onAuthSuccess?.(data.user);
      showToast('Account created; 18+ eligibility attested.', 'success');
      onClose();
    } catch (error) {
      setErrorMsg(error.message || 'Authentication service unavailable. Ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  };

  // Ensure consistent min-w-0 on form controls inside AuthAccountModal to prevent horizontal overflow
  // (already handled by parent layout; no inline change needed beyond this comment)

  const handleSignOut = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const response = await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' });
      if (!response.ok) throw new Error('The server did not revoke this session. You remain signed in.');
      onAuthSuccess?.(null);
      showToast('Session revoked and signed out.', 'info');
      onClose();
    } catch (error) {
      setErrorMsg(error.message || 'Unable to revoke this session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={fullPage ? 'key-auth-gate' : 'fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4'}
      onClick={fullPage ? undefined : onClose}
    >
      {fullPage && (
        <aside className="key-auth-story" aria-label="K.E.Y platform overview">
          <div className="key-auth-brand"><img src="/key-logo.svg" alt="" /><span>K.E.Y.</span><span className="key-auth-brand-tag">INTELLIGENCE, ORCHESTRATED.</span></div>
          <div className="key-auth-story-copy">
            <span className="key-auth-eyebrow">THE MULTI-AGENT WORKSPACE</span>
            <h1>One objective.<br /><em>Many minds.</em><br />One outcome.</h1>
            <p>Turn complex work into coordinated execution. Plan, delegate, supervise and ship from one command workspace.</p>
          </div>
          <div className="key-auth-flow" aria-label="Orchestration workflow">
            <span>OBJECTIVE</span><i /><span>PLAN</span><i /><span>EXECUTE</span><i /><span>DELIVER</span>
          </div>
          <div className="key-auth-story-foot"><span>BUILT FOR COMPLEX WORK</span><span>01 / 04</span></div>
        </aside>
      )}
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`key-auth-dialog key-modal-panel w-full rounded-surface bg-slate-900/95 border border-slate-800 p-5 text-slate-900 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto ${fullPage ? 'key-auth-dialog--page' : 'max-w-md'}`}
        role={fullPage ? 'region' : 'dialog'}
        aria-modal={fullPage ? undefined : 'true'}
        aria-label={fullPage ? 'Sign in to K.E.Y.' : 'Account and age verification'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-400 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{fullPage ? (mode === 'signin' ? 'Welcome back' : 'Create your account') : 'KEY Account & 18+ Gate'}</h2>
              <p className="text-[11px] text-slate-400">{fullPage ? 'Sign in to continue to your workspace.' : 'KEY Auth · HttpOnly SameSite=Lax · 18+ Gate'}</p>
            </div>
          </div>
          {!fullPage && <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900" aria-label="Close account dialog"><X className="w-4 h-4" /></button>}
        </div>

        {authUser ? (
          <div className="space-y-3 text-xs">
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{authUser.name || authUser.email}</div>
                  <div className="font-mono text-[11px] text-slate-400">{authUser.email}</div>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10.5px] font-medium">
                  18+ Attested
                </span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-950/70 hover:bg-rose-900/70 border border-rose-800/70 text-rose-200 font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{loading ? 'Revoking session…' : 'Sign Out & Revoke Session'}</span>
              </button>
            </div>

            {errorMsg && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{errorMsg}</div>}
            {!authUser.twoFactorEnabled && <p role="status" className="border-y border-key-border py-3 text-sm text-key-muted">Two-factor setup is unavailable because this server does not provide a 2FA endpoint.</p>}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-key-canvas border border-key-border text-sm" role="group" aria-label="Account access method">
              {[
                { id: 'signin', label: 'Sign In' },
                { id: 'signup', label: 'Sign Up' }
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={mode === t.id}
                  onClick={() => {
                    setMode(t.id);
                    setErrorMsg('');
                  }}
                  className={`min-h-10 rounded-lg font-medium transition ${
                    mode === t.id ? 'bg-key-selection text-key-primary' : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <p role="status" className="text-xs leading-relaxed text-key-muted">Email verification and password recovery are not configured yet; account recovery is unavailable in this beta.</p>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-950/70 border border-rose-800/80 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            {mode === 'signin' && (
              <form onSubmit={handleSignIn} className="space-y-3 text-xs">
                <label className="block text-slate-300 mb-1">Email
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="architect@domain.com"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <label className="block text-slate-300 mb-1">Password
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition"
                >
                  {loading ? 'Authenticating...' : 'Sign In'}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignUp} className="space-y-3 text-xs">
                <label className="block text-slate-300 mb-1">Display Name
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <label className="block text-slate-300 mb-1">Email
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="architect@domain.com"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block text-slate-300 mb-1">Password (12+ chars)
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 12 characters"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-slate-300 mb-1">Date of Birth (18+)
                    <input
                      type="date"
                      required
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmed18Plus}
                    onChange={(e) => setConfirmed18Plus(e.target.checked)}
                    className="rounded border-slate-700"
                  />
                  <span className="text-[11px] text-slate-300 leading-relaxed">
                    I confirm that I am <strong>18 years of age or older</strong>.
                  </span>
                </label>

                <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <input
                    type="checkbox"
                    checked={acceptedLegal}
                    aria-label="Accept the Terms and Privacy Policy"
                    aria-describedby="account-legal-description"
                    onChange={(e) => setAcceptedLegal(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700"
                  />
                  <span id="account-legal-description" className="text-[11px] text-slate-300 leading-relaxed">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenLegal?.();
                      }}
                      className="text-blue-400 underline"
                    >
                      Terms & Privacy Policy
                    </button>.
                  </span>
                </div>

                <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marketingOptIn}
                    onChange={(e) => setMarketingOptIn(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700"
                  />
                  <span className="text-[11px] text-slate-400 leading-relaxed">
                    (Optional) Send me product release notes and updates. You can withdraw consent anytime.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading || !confirmed18Plus || !acceptedLegal}
                  className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium transition"
                >
                  {loading ? 'Verifying 18+ & Creating Account...' : 'Verify 18+ & Create Account'}
                </button>
              </form>
            )}

          </>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 15. MAIN APPLICATION SHELL & ORCHESTRATION SUPERVISOR ENGINE
// ============================================================================

function KEYOSApp() {
  const [activeTab, setActiveTab] = useState('orchestrator');
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('key_theme_v1') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  useEffect(() => {
    document.documentElement.dataset.keyTheme = theme;
    try { localStorage.setItem('key_theme_v1', theme); } catch { /* storage may be unavailable */ }
  }, [theme]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavTriggerRef = useRef(null);
  const mobileNavPanelRef = useRef(null);
  const mobileNavCloseRef = useRef(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [authCheckComplete, setAuthCheckComplete] = useState(false);
  const [authServiceUnavailable, setAuthServiceUnavailable] = useState(false);
  const [authRetryKey, setAuthRetryKey] = useState(0);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [inspectedTask, setInspectedTask] = useState(null);
  const taskDialogRef = useDialogKeyboard(Boolean(inspectedTask), () => setInspectedTask(null));
  const { addToast: showToast } = useToast();
  const [backendOnline, setBackendOnline] = useState(false);
  const [cookieBannerDismissed, setCookieBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem('key_cookie_notice_v1') === 'acknowledged';
    } catch {
      return false;
    }
  });
  const runControllersRef = useRef(new Map());
  // These refs are initialized before state declarations, then synchronized
  // once the corresponding state values have been created below.
  const projectsRef = useRef(null);
  const agentsRef = useRef(null);
  const memoriesRef = useRef(null);
  const buildsRef = useRef(null);
  const workspaceSyncRef = useRef(null);
  const migratingBuildIdsRef = useRef(new Set());

  const [workspaceId, setWorkspaceId] = useState(() => {
    try {
      const existing = localStorage.getItem('key_workspace_id');
      if (existing) return existing;
      const fresh = `ws-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('key_workspace_id', fresh);
      return fresh;
    } catch {
      return 'default';
    }
  });

  const [projects, setProjects] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_projects_v1') || 'null');
      return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_PROJECTS;
    } catch {
      return DEFAULT_PROJECTS;
    }
  });

  const [activeProjectId, setActiveProjectId] = useState(() => projects[0]?.id || 'proj-default');

  const [providers, setProviders] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_providers_v1') || 'null');
      return Array.isArray(saved) && saved.length > 0 ? normalizeStoredProviders(saved) : DEFAULT_PROVIDERS;
    } catch {
      return DEFAULT_PROVIDERS;
    }
  });

  const providerSessionExpiryNoticesRef = useRef(new Set());
  const providersRef = useRef(providers);
  providersRef.current = providers;
  useEffect(() => {
    if (!authUser?.id || !workspaceId) return undefined;
    let cancelled = false;
    let inFlight = false;
    const renewActiveProviderSessions = async () => {
      if (cancelled || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const active = providersRef.current.filter((provider) =>
          provider.serverConnectionId && provider.status === 'connected' && provider.enabled !== false
        );
        for (const provider of active) {
          if (cancelled) break;
          try {
            const response = await fetch(
              `/api/v1/providers/${encodeURIComponent(provider.serverConnectionId)}/session/renew`,
              {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ workspaceId })
              }
            );
            if (response.status === 409) {
              setProviders((previous) => previous.map((item) =>
                item.serverConnectionId === provider.serverConnectionId
                  ? { ...item, status: 'needs_reconnect', enabled: false, maskedKey: 'Session expired · reconnect required' }
                  : item
              ));
              if (!providerSessionExpiryNoticesRef.current.has(provider.serverConnectionId)) {
                providerSessionExpiryNoticesRef.current.add(provider.serverConnectionId);
                showToast(`${provider.name} session expired. Reconnect it to continue using its models.`, 'warning');
              }
              continue;
            }
            if (!response.ok) continue;
            const data = await response.json().catch(() => ({}));
            providerSessionExpiryNoticesRef.current.delete(provider.serverConnectionId);
            if (data.credentialExpiresAt) {
              setProviders((previous) => previous.map((item) =>
                item.serverConnectionId === provider.serverConnectionId
                  ? { ...item, credentialExpiresAt: data.credentialExpiresAt }
                  : item
              ));
            }
          } catch {
            // Temporary network failures do not invalidate a credential session.
          }
        }
      } finally {
        inFlight = false;
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void renewActiveProviderSessions();
    };
    const interval = window.setInterval(() => void renewActiveProviderSessions(), 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    void renewActiveProviderSessions();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authUser?.id, workspaceId, setProviders, showToast]);

  const [agents, setAgents] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_agents_v1') || 'null');
      return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_AGENTS;
    } catch {
      return DEFAULT_AGENTS;
    }
  });

  const [runs, setRuns] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_runs_v1') || 'null');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [chatSessions, setChatSessions] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_sessions_v1') || 'null');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [activeSessionId, setActiveSessionId] = useState(null);
  const [workspaceCacheReady, setWorkspaceCacheReady] = useState(false);
  const [workspaceSnapshotOwner, setWorkspaceSnapshotOwner] = useState(null);
  const [activeRunId, setActiveRunId] = useState(null);

  const [memories, setMemories] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_memories_v1') || 'null');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [builds, setBuilds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('key_builds_v1') || 'null');
      return Array.isArray(saved) ? saved.map((build) => ({
        ...build,
        localOnly: build.localOnly || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(build.id || '')
      })) : [];
    } catch {
      return [];
    }
  });

  const [selectedBuildId, setSelectedBuildId] = useState(null);
  const [buildUpdateTargetId, setBuildUpdateTargetId] = useState(null);

  const [events, setEvents] = useState([]);
  const [routingStrategy, setRoutingStrategy] = useState('balanced');
  const [maxConcurrency, setMaxConcurrency] = useState(2);

  // Keep async callbacks pointed at the latest workspace state.
  projectsRef.current = projects;
  agentsRef.current = agents;
  memoriesRef.current = memories;
  buildsRef.current = builds;

  useEffect(() => {
    if (!authCheckComplete) return;
    if (!authUser?.id) {
      setWorkspaceSnapshotOwner(null);
      return;
    }

    let previousOwner = null;
    try {
      previousOwner = localStorage.getItem('key_snapshot_owner_v1');
    } catch {
      // Storage may be unavailable; server hydration remains authoritative.
    }

    if (previousOwner !== authUser.id) {
      clearWorkspaceSnapshot(localStorage);
      try {
        localStorage.setItem('key_snapshot_owner_v1', authUser.id);
      } catch {
        // Storage may be unavailable; do not block the signed-in workspace.
      }
      setProjects(DEFAULT_PROJECTS);
      setProviders(DEFAULT_PROVIDERS);
      setAgents(DEFAULT_AGENTS);
      setRuns([]);
      setChatSessions([]);
      setMemories([]);
      setBuilds([]);
      setActiveSessionId(null);
      setActiveProjectId(DEFAULT_PROJECTS[0]?.id || 'proj-default');
      setActiveRunId(null);
    }
    setWorkspaceSnapshotOwner(authUser.id);
  }, [authCheckComplete, authUser?.id]);

  useEffect(() => {
    if (!authUser?.id || workspaceSnapshotOwner !== authUser.id
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) return;
    try {
      localStorage.setItem('key_workspace_id', workspaceId);
    } catch {
      // Storage may be unavailable; the authenticated server session owns this ID.
    }
  }, [authUser?.id, workspaceSnapshotOwner, workspaceId]);

  useEffect(() => {
    if (authUser?.id && (workspaceSnapshotOwner !== authUser.id || !workspaceCacheReady)) return;
    try {
      localStorage.setItem('key_projects_v1', JSON.stringify(projects));
      const safeProviderSnapshot = sanitizeProviderSnapshot(providers);
      localStorage.setItem('key_providers_v1', JSON.stringify(safeProviderSnapshot));
      localStorage.setItem('key_agents_v1', JSON.stringify(agents));
      localStorage.setItem('key_runs_v1', JSON.stringify(runs.slice(0, 80)));
      localStorage.setItem('key_sessions_v1', JSON.stringify(chatSessions.slice(0, 60)));
      localStorage.setItem('key_memories_v1', JSON.stringify(memories.slice(0, 100)));
      localStorage.setItem('key_builds_v1', JSON.stringify(builds.filter((build) => build.localOnly).slice(0, 40)));
    } catch {
      // ignore storage quota errors
    }
  }, [projects, providers, agents, runs, chatSessions, memories, builds, authUser?.id, workspaceCacheReady, workspaceSnapshotOwner]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const trigger = mobileNavTriggerRef.current;
    mobileNavCloseRef.current?.focus();
    const handleNavigationKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileNavOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const nodes = mobileNavPanelRef.current?.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const focusable = Array.from(nodes || []).filter((node) => !node.hasAttribute('hidden'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleNavigationKeyDown);
    return () => {
      window.removeEventListener('keydown', handleNavigationKeyDown);
      trigger?.focus();
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    let cancelled = false;
    const healthController = new AbortController();
    const sessionController = new AbortController();

    // Liveness and authentication are independent: a degraded optional
    // dependency (for example Redis credential brokering) must not prevent
    // an existing account session from being restored.
    const healthTimeout = setTimeout(() => healthController.abort(), 6000);
    const sessionTimeout = setTimeout(() => sessionController.abort(), 8000);

    fetch('/api/v1/health', { signal: healthController.signal })
      .then((res) => {
        if (!cancelled) setBackendOnline(res.ok);
      })
      .catch(() => {
        if (!cancelled) setBackendOnline(false);
      })
      .finally(() => clearTimeout(healthTimeout));

    fetch('/api/v1/auth/me', {
      credentials: 'include',
      signal: sessionController.signal
    })
      .then(async (meRes) => {
        if (meRes.status === 401) {
          if (!cancelled) setAuthServiceUnavailable(false);
          return;
        }
        if (!meRes.ok) {
          if (!cancelled) setAuthServiceUnavailable(true);
          return;
        }
        const md = await meRes.json().catch(() => null);
        if (cancelled) return;
        if (!md?.user) {
          setAuthServiceUnavailable(true);
          return;
        }
        setAuthServiceUnavailable(false);
        setAuthUser(md.user);
        const serverWsId = md.workspaces?.[0]?.id || workspaceId;
        setRuns((previous) => previous.filter((run) => run.workspaceId === serverWsId));
        if (serverWsId && serverWsId !== workspaceId) setWorkspaceId(serverWsId);

      })
      .catch(() => {
        if (!cancelled) setAuthServiceUnavailable(true);
      })
      .finally(() => {
        clearTimeout(sessionTimeout);
        if (!cancelled) setAuthCheckComplete(true);
      });

    return () => {
      cancelled = true;
      clearTimeout(healthTimeout);
      clearTimeout(sessionTimeout);
      healthController.abort();
      sessionController.abort();
    };
  }, [authUser?.id, authRetryKey]);

  useEffect(() => {
    if (!authUser?.id || !backendOnline || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) {
      setWorkspaceCacheReady(true);
    } else {
      setWorkspaceCacheReady(false);
    }
  }, [authUser?.id, backendOnline, workspaceId, workspaceSnapshotOwner]);

  useEffect(() => {
    if (!backendOnline || !authUser?.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i.test(workspaceId)) return undefined;
    const syncKey = authUser.id + ':' + workspaceId;
    if (workspaceSyncRef.current === syncKey) return undefined;
    workspaceSyncRef.current = syncKey;
    let cancelled = false;
    const syncWorkspaceResources = async () => {
      try {
        const [projectResponse, agentResponse, providerResponse, sessionResponse] = await Promise.all([
          fetch(`/api/v1/workspace/projects?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' }),
          fetch(`/api/v1/workspace/agents?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' }),
          fetch(`/api/v1/providers?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' }),
          fetch(`/api/v1/chat-sessions?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' })
        ]);
        const projectData = await readProviderApiResponse(projectResponse);
        const agentData = await readProviderApiResponse(agentResponse);
        const providerData = await readProviderApiResponse(providerResponse);
        const sessionData = await readProviderApiResponse(sessionResponse);
        if (cancelled) return;
        setProviders((previous) => reconcileServerProviders(previous, providerData.connections));
        let serverProjects = Array.isArray(projectData.projects) ? [...projectData.projects] : [];
        const localProjectIdByServerId = new Map();
        const localProjects = projectsRef.current.length ? projectsRef.current : DEFAULT_PROJECTS;
        for (const localProject of localProjects) {
          if (cancelled) return;
          const localName = String(localProject.name || 'My Project').trim().toLowerCase();
          const existingProject = serverProjects.find((project) => String(project.name || '').trim().toLowerCase() === localName);
          if (existingProject) {
            localProjectIdByServerId.set(existingProject.id, localProject.id);
            continue;
          }
          if (cancelled) return;
          const response = await fetch('/api/v1/workspace/projects', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId, name: String(localProject.name || 'My Project').slice(0, 120), description: String(localProject.description || '').slice(0, 2000) })
          });
          const data = await readProviderApiResponse(response);
          if (cancelled) return;
          if (data.project) {
            serverProjects.push(data.project);
            localProjectIdByServerId.set(data.project.id, localProject.id);
          }
        }
        const synchronizedMemories = [];
        for (const project of serverProjects) {
          if (cancelled) return;
          const memoryResponse = await fetch(`/api/v1/workspace/memory?workspaceId=${encodeURIComponent(workspaceId)}&projectId=${encodeURIComponent(project.id)}`, { credentials: 'include' });
          const memoryData = await readProviderApiResponse(memoryResponse);
          if (cancelled) return;
          let projectMemories = Array.isArray(memoryData.memories) ? memoryData.memories : [];
          const legacyProjectId = localProjectIdByServerId.get(project.id) ||
            projectsRef.current.find((item) => String(item.name || '').trim().toLowerCase() === String(project.name || '').trim().toLowerCase())?.id;
          const legacyMemories = legacyProjectId
            ? memoriesRef.current.filter((memory) => memory.projectId === legacyProjectId && String(memory.title || '').trim() && String(memory.summary || '').trim())
            : [];
          const existingMemoryKeys = new Set(projectMemories.map((memory) =>
            String(memory.title || '').trim().toLowerCase() + '|' + String(memory.summary || '').trim()
          ));
          for (const memory of legacyMemories) {
            if (cancelled) return;
            const memoryKey = String(memory.title || '').trim().toLowerCase() + '|' + String(memory.summary || '').trim();
            if (existingMemoryKeys.has(memoryKey)) continue;
            const response = await fetch('/api/v1/workspace/memory', {
              method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId, projectId: project.id,
                title: String(memory.title || 'Project memory').slice(0, 160),
                summary: String(memory.summary || '').slice(0, 10000),
                category: memory.category === 'decision' ? 'decision' : 'discovery',
                source: String(memory.source || 'Migrated local project memory').slice(0, 120)
              })
            });
            const created = await readProviderApiResponse(response);
            if (cancelled) return;
            if (created.memory) {
              projectMemories.push(created.memory);
              existingMemoryKeys.add(memoryKey);
            }
          }
          synchronizedMemories.push(...projectMemories);
        }
        if (cancelled) return;
        setMemories(synchronizedMemories.map((memory) => ({
          id: memory.id, projectId: memory.projectId, category: memory.category,
          title: memory.title, summary: memory.summary, source: memory.source,
          createdAt: memory.createdAt, updatedAt: memory.updatedAt
        })));
        if (serverProjects.length) {
          setProjects(serverProjects.map((project) => ({ id: project.id, name: project.name, description: project.description, createdAt: project.createdAt, updatedAt: project.updatedAt })));
          setActiveProjectId((current) => serverProjects.some((project) => project.id === current) ? current : serverProjects[0].id);
        }
        let serverAgents = Array.isArray(agentData.agents) ? [...agentData.agents] : [];
        for (const agent of (agentsRef.current.length ? agentsRef.current : DEFAULT_AGENTS)) {
          if (cancelled) return;
          const agentName = String(agent.name || 'Specialist').trim().toLowerCase();
          const agentRole = String(agent.role || 'worker').trim().toLowerCase();
          if (serverAgents.some((existing) =>
            String(existing.name || '').trim().toLowerCase() === agentName &&
            String(existing.role || '').trim().toLowerCase() === agentRole
          )) continue;
          const response = await fetch('/api/v1/workspace/agents', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId, name: String(agent.name || 'Specialist').slice(0, 120), role: String(agent.role || 'worker').slice(0, 64),
              modelId: agent.preferredModelId && agent.preferredModelId !== 'auto' ? agent.preferredModelId : null,
              capabilities: Array.isArray(agent.capabilities) ? agent.capabilities.slice(0, 40) : [],
              status: agent.enabled === false ? 'disabled' : 'idle',
              configuration: {
                description: String(agent.description || '').slice(0, 500),
                systemPrompt: String(agent.systemPrompt || '').slice(0, 12000),
                runtimeType: ['native', 'tool', 'mcp'].includes(agent.runtimeType) ? agent.runtimeType : 'native',
                preferredProviderId: String(agent.preferredProviderId || 'auto').slice(0, 200),
                preferredModelId: String(agent.preferredModelId || 'auto').slice(0, 200)
              }
            })
          });
          const data = await readProviderApiResponse(response);
          if (cancelled) return;
          if (data.agent) serverAgents.push(data.agent);
        }
        if (cancelled) return;
        if (serverAgents.length) setAgents(serverAgents.map((agent) => ({
          id: agent.id, name: agent.name, role: agent.role,
          runtimeType: agent.configuration?.runtimeType || 'native',
          description: agent.configuration?.description || '',
          capabilities: agent.capabilities || [],
          preferredProviderId: agent.configuration?.preferredProviderId || 'auto',
          preferredModelId: agent.configuration?.preferredModelId || agent.modelId || 'auto',
          enabled: !['disabled', 'paused'].includes(agent.status),
          systemPrompt: agent.configuration?.systemPrompt || ''
        })));

        const remoteSessions = Array.isArray(sessionData.sessions) ? [...sessionData.sessions] : [];
        const remoteSessionIds = new Set(remoteSessions.map((session) => session.id));
        for (const legacy of chatSessions.slice(0, 100)) {
          if (cancelled) return;
          if (!legacy?.id || remoteSessionIds.has(legacy.id)) continue;
          const mappedProject = [...localProjectIdByServerId.entries()].find(([, localId]) => localId === legacy.projectId)?.[0];
          const projectId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(legacy.projectId || '')
            ? legacy.projectId : (mappedProject || null);
          const imported = await fetch('/api/v1/chat-sessions', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId, id: String(legacy.id).slice(0, 80), projectId,
              title: String(legacy.title || 'Imported chat').slice(0, 160),
              createdAt: legacy.createdAt, updatedAt: legacy.updatedAt
            })
          }).then(readProviderApiResponse);
          if (cancelled) return;
          if (imported.session) {
            remoteSessions.push(imported.session);
            remoteSessionIds.add(imported.session.id);
          }
        }
        if (cancelled) return;
        setChatSessions(remoteSessions);
        setWorkspaceCacheReady(true);
      } catch (error) {
        if (cancelled) return;
        if (workspaceSyncRef.current === syncKey) workspaceSyncRef.current = null;
        setWorkspaceCacheReady(true);
        showToast(error.message || 'Could not synchronize projects and agents.', 'warning');
      }
    };
    void syncWorkspaceResources();
    return () => {
      cancelled = true;
      if (workspaceSyncRef.current === syncKey) workspaceSyncRef.current = null;
    };
  }, [backendOnline, authUser?.id, workspaceId]);

  useEffect(() => {
    if (!backendOnline || !authUser?.id || workspaceSnapshotOwner !== authUser.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) return undefined;
    let cancelled = false;
    const loadBuilds = async () => {
      try {
        const list = await fetch(`/api/v1/builds?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' }).then(readProviderApiResponse);
        if (cancelled) return;
        const hydrated = await Promise.all((list.builds || []).map(async (build) => {
          const detail = await fetch(`/api/v1/builds/${encodeURIComponent(build.id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { credentials: 'include' }).then(readProviderApiResponse);
          const versions = detail.versions || [];
          const current = detail.currentVersion || null;
          return {
            id: build.id,
            workspaceId,
            projectId: build.projectId || activeProjectId,
            title: build.title,
            objective: build.objective,
            htmlDoc: current?.htmlDoc || '',
            language: current?.language || 'html',
            sourceFiles: current?.sourceFiles || [],
            currentVersion: build.currentVersion,
            versions,
            createdAt: build.createdAt,
            updatedAt: build.updatedAt
          };
        }));
        if (cancelled) return;
        const legacyBuilds = buildsRef.current.filter((build) => build.localOnly).slice(0, 40);
        const migratedLegacyIds = new Set();
        for (const legacy of legacyBuilds) {
          if (cancelled) return;
          if (!legacy.id || migratingBuildIdsRef.current.has(legacy.id)) continue;
          if (typeof legacy.htmlDoc !== 'string' || !legacy.htmlDoc.trim()) continue;
          migratingBuildIdsRef.current.add(legacy.id);
          try {
            if (cancelled) return;
            const saved = await fetch('/api/v1/builds', {
              method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId,
                projectId: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(legacy.projectId || '') ? legacy.projectId : null,
                title: String(legacy.title || 'Imported local build').slice(0, 160),
                objective: String(legacy.objective || 'Imported local build').slice(0, 10000),
                language: ['html', 'react', 'multi-file'].includes(legacy.language) ? legacy.language : 'html',
                htmlDoc: legacy.htmlDoc,
                sourceFiles: Array.isArray(legacy.sourceFiles) ? legacy.sourceFiles : []
              })
            }).then(readProviderApiResponse);
            if (cancelled) return;
            hydrated.push({
              id: saved.build.id, workspaceId, projectId: saved.build.projectId || activeProjectId,
              title: saved.build.title, objective: saved.build.objective,
              htmlDoc: saved.version.htmlDoc, language: saved.version.language,
              sourceFiles: saved.version.sourceFiles || [], currentVersion: saved.build.currentVersion,
              versions: [saved.version], createdAt: saved.build.createdAt, updatedAt: saved.build.updatedAt
            });
            migratedLegacyIds.add(legacy.id);
          } catch (error) {
            if (!cancelled) showToast(error.message || 'A local build could not be imported into Supabase yet.', 'warning');
          } finally {
            migratingBuildIdsRef.current.delete(legacy.id);
          }
        }
        if (cancelled) return;
        const serverIds = new Set(hydrated.map((build) => build.id));
        setBuilds((previous) => [
          ...hydrated,
          ...previous.filter((build) =>
            (build.localOnly && !migratedLegacyIds.has(build.id)) ||
            (!build.localOnly && !serverIds.has(build.id))
          )
        ]);
      } catch (error) {
        if (!cancelled) showToast(error.message || 'Unable to restore workspace builds.', 'error');
      }
    };
    void loadBuilds();
    return () => { cancelled = true; };
  }, [backendOnline, authUser?.id, workspaceId, activeProjectId, showToast]);

  useEffect(() => {
    if (!backendOnline || !authUser || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) return undefined;
    let cancelled = false;
    let pollTimer = null;
    const streams = new Map();
    const activeBackendIds = new Set();

    const mapTask = (row, fallbackStatus = 'completed', existingTasks = []) => {
      const result = row.result && typeof row.result === 'object' ? row.result : {};
      const providerConnectionId = row.assigned_provider_connection_id || result.providerConnectionId;
      const provider = providers.find((item) =>
        (providerConnectionId && item.serverConnectionId === providerConnectionId) ||
        (result.provider && item.typeId === result.provider)
      );
      const modelId = result.model || row.input?.modelId || '';
      const usageReported = Number.isFinite(result.inputTokens) && Number.isFinite(result.outputTokens);
      const inputTokens = usageReported ? result.inputTokens : null;
      const outputTokens = usageReported ? result.outputTokens : null;
      const estimatedCost = null; // Cost is sourced from immutable server usage-event pricing only.
      const prior = existingTasks.find((task) => task.id === row.task_key);
      return {
        ...(prior || {}),
        id: row.task_key,
        backendTaskId: row.id || prior?.backendTaskId,
        createdAt: row.created_at || prior?.createdAt,
        updatedAt: row.updated_at || prior?.updatedAt,
        title: row.title || prior?.title || row.task_key,
        description: row.instructions || prior?.description || '',
        status: row.status === 'ready' ? 'pending' : row.status || fallbackStatus,
        output: result.text || result.output || result.error?.message || result.verificationError?.message || '',
        errorCode: result.error?.code || result.verificationError?.code || null,
        providerId: provider?.id || result.provider || prior?.providerId || null,
        providerConnectionId,
        modelId,
        inputTokens,
        outputTokens,
        usageReported,
        latencyMs: Number(result.latencyMs) || null,
        estimatedCost,
        retries: Math.max(0, (Number(row.attempt_count) || 0) - 1),
        dependencies: Array.isArray(row.dependencies) ? row.dependencies : prior?.dependencies || [],
        verified: false,
        verificationNote: row.task_key === 'final_verification'
          ? (result.verificationError ? 'Independent review unavailable; the deliverable was preserved.' : 'Independent model review completed; see the run verification summary.')
          : 'Independent verification has not run.'
      };
    };

    const mapRun = (summary, taskRows, existing = null) => {
      const fallbackStatus = summary.status === 'completed' ? 'completed' : 'pending';
      const taskKeyById = new Map((taskRows || []).filter((row) => row.id).map((row) => [row.id, row.task_key]));
      const tasks = (taskRows || []).map((row) => mapTask({
        ...row,
        dependencies: Array.isArray(row.dependencies) ? row.dependencies.map((id) => taskKeyById.get(id)).filter(Boolean) : []
      }, fallbackStatus, existing?.tasks || []));
      const synthesis = tasks.find((task) => task.id === 'final_synthesis');
      const reportedTasks = tasks.filter((task) => task.usageReported);
      const inputTokens = reportedTasks.reduce((sum, task) => sum + task.inputTokens, 0);
      const outputTokens = reportedTasks.reduce((sum, task) => sum + task.outputTokens, 0);
      const totalCost = null;
      return {
        ...(existing || {}),
        id: existing?.id || `run-${summary.id}`,
        backendRunId: summary.id,
        workspaceId,
        sessionId: summary.sessionId || existing?.sessionId || null,
        projectId: summary.projectId || existing?.projectId || null,
        objective: summary.objective,
        status: summary.status,
        pausedAt: summary.pausedAt || null,
        tasks,
        finalOutput: synthesis?.output || tasks.find((task) => task.id !== 'final_synthesis')?.output || existing?.finalOutput || '',
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        totalCost,
        createdAt: summary.createdAt || existing?.createdAt || new Date().toISOString(),
        updatedAt: summary.updatedAt || existing?.updatedAt || null,
        completedAt: summary.completedAt || null,
        events: Array.isArray(summary.events) ? summary.events : (existing?.events || []),
        error: summary.result?.error?.message || existing?.error || null,
        backendResult: summary.result || null,
        verified: summary.result?.verified === true,
        verificationStatus: summary.result?.verificationStatus || 'not_run',
        verificationChecks: summary.result?.verification?.checks || [],
        verificationSummary: summary.result?.verification?.modelReview?.summary || null,
        verificationNote: summary.result?.verificationStatus === 'verified'
          ? 'Structural checks and a separate-model review passed. Model review is evidence-based assistance, not a mathematical proof.'
          : summary.result?.verificationStatus === 'structural_checks_passed'
            ? 'Deterministic structural checks passed. No independent model review was performed for this run.'
            : summary.result?.verificationStatus === 'issues_found'
              ? 'Verification checks found incomplete evidence. This run is not verified.'
              : summary.result?.verificationStatus?.startsWith('model_review_')
                ? 'Independent model review: ' + summary.result.verificationStatus.replace('model_review_', '').replaceAll('_', ' ') + '. This run is not marked verified.'
                : summary.result?.verificationStatus === 'unavailable'
                  ? 'Verification was unavailable. This run is not verified.'
                  : summary.result?.verificationStatus === 'pending'
                    ? 'Execution finished. Independent review and structural checks are running.'
                    : 'Verification has not run.'
      };
    };

    const refreshOne = async (backendRunId) => {
      const response = await fetch(
        `/api/v1/runs/${encodeURIComponent(backendRunId)}?workspaceId=${encodeURIComponent(workspaceId)}`,
        { credentials: 'include' }
      );
      const snapshot = await readProviderApiResponse(response);
      if (cancelled) return;
      setRuns((previous) => {
        const index = previous.findIndex((run) => run.backendRunId === backendRunId);
        if (index < 0) return previous;
        const updated = mapRun({ ...snapshot.run, events: snapshot.events }, snapshot.tasks, previous[index]);
        const next = [...previous];
        next[index] = updated;
        return next;
      });
      if (['completed', 'failed', 'cancelled'].includes(snapshot.run.status)) {
        activeBackendIds.delete(backendRunId);
        streams.get(backendRunId)?.close();
        streams.delete(backendRunId);
        if (activeBackendIds.size === 0 && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      }
    };

    const loadHistory = async () => {
      const response = await fetch(
        `/api/v1/runs?workspaceId=${encodeURIComponent(workspaceId)}`,
        { credentials: 'include' }
      );
      const data = await readProviderApiResponse(response);
      if (cancelled) return;
      const serverRuns = Array.isArray(data.runs) ? data.runs : [];
      const hydrated = await Promise.all(serverRuns.map(async (summary) => {
        let taskRows = [];
        let runEvents = [];
        let currentSummary = summary;
        try {
            const detailResponse = await fetch(
              `/api/v1/runs/${encodeURIComponent(summary.id)}?workspaceId=${encodeURIComponent(workspaceId)}`,
              { credentials: 'include' }
            );
            const detail = await readProviderApiResponse(detailResponse);
            currentSummary = detail.run;
            taskRows = detail.tasks || [];
            runEvents = detail.events || [];
        } catch {
          // The run summary still provides a useful history entry.
        }
        return mapRun({ ...currentSummary, events: runEvents }, taskRows);
      }));
      if (cancelled) return;
      setRuns((previous) => {
        const previousByBackendId = new Map(
          previous.filter((run) => run.backendRunId && run.workspaceId === workspaceId).map((run) => [run.backendRunId, run])
        );
        const merged = hydrated.map((run) => {
          const existing = previousByBackendId.get(run.backendRunId);
          return existing
            ? { ...existing, ...run, id: existing.id, sessionId: existing.sessionId, projectId: existing.projectId }
            : run;
        });
        return merged.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).slice(0, 80);
      });

      for (const run of hydrated.filter((item) => ['queued', 'running', 'verifying'].includes(item.status))) {
        activeBackendIds.add(run.backendRunId);
        if (typeof EventSource !== 'undefined') {
          const stream = new EventSource(
            `/api/v1/runs/${encodeURIComponent(run.backendRunId)}/events?workspaceId=${encodeURIComponent(workspaceId)}`,
            { withCredentials: true }
          );
          stream.addEventListener('run_event', () => void refreshOne(run.backendRunId).catch(() => {}));
          stream.onerror = () => void refreshOne(run.backendRunId).catch(() => {});
          streams.set(run.backendRunId, stream);
        }
      }
      if (activeBackendIds.size) {
        pollTimer = setInterval(() => {
          for (const id of activeBackendIds) void refreshOne(id).catch(() => {});
        }, 5000);
      }
    };

    void loadHistory().catch(() => {});
    return () => {
      cancelled = true;
      if (pollTimer) clearInterval(pollTimer);
      for (const stream of streams.values()) stream.close();
      streams.clear();
    };
  }, [backendOnline, authUser?.id, workspaceId, providers]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setInspectedTask(null);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);


  const emitEvent = useCallback((evt) => {
    const entry = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...evt
    };
    setEvents((prev) => [entry, ...prev].slice(0, 120));
  }, []);

  const handleSetRunPaused = useCallback(async (runId, paused) => {
    const existingRun = runs.find((run) => run.id === runId);
    const backendRunId = existingRun?.backendRunId;
    if (!backendRunId || !backendOnline || !authUser) {
      showToast('Connect to the K.E.Y. backend before changing run state.', 'warning');
      return;
    }
    try {
      const response = await fetch(`/api/v1/runs/${encodeURIComponent(backendRunId)}/${paused ? 'pause' : 'resume'}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showToast(data?.error?.message || 'K.E.Y. could not update this run. Its server state was left unchanged.', 'warning');
        return;
      }
      setRuns((previous) => previous.map((run) => run.backendRunId === backendRunId ? { ...run, pausedAt: paused ? new Date().toISOString() : null } : run));
      showToast(paused ? 'Run paused. In-flight tasks may finish, but no new tasks will start.' : 'Run resumed. Pending tasks may continue.', 'success');
    } catch {
      showToast('The backend could not be reached. The run state was not changed.', 'warning');
    }
  }, [runs, backendOnline, authUser, workspaceId, showToast]);

  const handlePauseRun = useCallback((runId) => handleSetRunPaused(runId, true), [handleSetRunPaused]);
  const handleResumeRun = useCallback((runId) => handleSetRunPaused(runId, false), [handleSetRunPaused]);

  const handleCancelRun = useCallback(
    async (runId) => {
      const existingRun = runs.find((run) => run.id === runId);
      const backendRunId = existingRun?.backendRunId;
      if (backendRunId) {
        if (!backendOnline || !authUser) {
          showToast('Reconnect to KEY before cancelling this server run.', 'warning');
          return;
        }
        try {
          const response = await fetch(`/api/v1/runs/${encodeURIComponent(backendRunId)}/cancel`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId })
          });
          if (!response.ok) {
            showToast('KEY could not cancel this run. It may already be finished; its server status was left unchanged.', 'warning');
            return;
          }
        } catch {
          showToast('The backend could not be reached, so the run was not marked cancelled.', 'warning');
          return;
        }
      }

      const ctrl = runControllersRef.current.get(runId);
      if (ctrl) {
        ctrl.abort();
        runControllersRef.current.delete(runId);
      }
      setRuns((prev) =>
        prev.map((run) =>
          run.id === runId
            ? {
                ...run,
                status: 'cancelled',
                error: 'Orchestration run cancelled by user.',
                tasks: (run.tasks || []).map((task) =>
                  task.status === 'running' || task.status === 'pending' ? { ...task, status: 'cancelled' } : task
                )
              }
            : run
        )
      );
      showToast(`Cancelled orchestration run ${runId}.`, 'info');
    },
    [backendOnline, authUser, workspaceId, runs, showToast]
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const projectRuns = useMemo(
    () => runs.filter((r) => r.projectId === activeProjectId),
    [runs, activeProjectId]
  );
  const sessionRuns = useMemo(() => {
    if (!activeSessionId) return [];
    return projectRuns.filter((r) => (r.sessionId || 'default-session') === activeSessionId);
  }, [projectRuns, activeSessionId]);

  const activeRun = useMemo(
    () => sessionRuns.find((r) => r.id === activeRunId) || sessionRuns[0] || projectRuns[0] || null,
    [sessionRuns, activeRunId, projectRuns]
  );
  const projectMemories = useMemo(
    () => memories.filter((m) => m.projectId === activeProjectId),
    [memories, activeProjectId]
  );
  const projectBuilds = useMemo(
    () => builds.filter((b) => b.projectId === activeProjectId),
    [builds, activeProjectId]
  );

  const buildUpdateTarget = useMemo(
    () => builds.find((build) => build.id === buildUpdateTargetId) || null,
    [builds, buildUpdateTargetId]
  );

  const sessionMetrics = useMemo(() => {
    const map = {};
    for (const r of runs) {
      for (const t of r.tasks || []) {
        if (!t.providerId) continue;
        if (!map[t.providerId]) map[t.providerId] = { tokens: 0, cost: 0, costKnown: true, reportedTasks: 0, totalTasks: 0 };
        map[t.providerId].totalTasks += 1;
        if (t.usageReported && Number.isFinite(t.inputTokens) && Number.isFinite(t.outputTokens)) {
          map[t.providerId].tokens += t.inputTokens + t.outputTokens;
          map[t.providerId].reportedTasks += 1;
        }
        if (Number.isFinite(t.estimatedCost)) map[t.providerId].cost += t.estimatedCost;
        else map[t.providerId].costKnown = false;
      }
    }
    return map;
  }, [runs]);

  const eligibleModelCount = useMemo(() => {
    return providers
      .filter((p) => p.enabled && (p.status === 'connected' || p.status === 'tested' || p.status === 'configured'))
      .reduce((sum, p) => sum + (p.models || []).filter((m) => m.enabled !== false).length, 0);
  }, [providers]);

  const handleNewChat = useCallback(() => {
    setActiveSessionId(null);
    setActiveRunId(null);
    setActiveTab('orchestrator');
    setMobileNavOpen(false);
  }, []);

  const handleOpenSession = useCallback((sessId, projId) => {
    if (projId) setActiveProjectId(projId);
    setActiveSessionId(sessId);
    setActiveRunId(null);
    setActiveTab('orchestrator');
    setMobileNavOpen(false);
  }, []);

  const handleDeleteSession = useCallback(
    async (sessId) => {
      if (backendOnline && authUser?.id) {
        try {
          await fetch(`/api/v1/chat-sessions/${encodeURIComponent(sessId)}?workspaceId=${encodeURIComponent(workspaceId)}`, {
            method: 'DELETE', credentials: 'include'
          }).then(readProviderApiResponse);
        } catch (error) {
          showToast(error.message || 'Could not delete this chat thread from the workspace.', 'error');
          return;
        }
      }
      setChatSessions((prev) => prev.filter((s) => s.id !== sessId));
      setRuns((prev) => prev.filter((r) => (r.sessionId || 'default-session') !== sessId));
      if (activeSessionId === sessId) {
        setActiveSessionId(null);
        setActiveRunId(null);
      }
      showToast('Chat thread deleted.', 'info');
    },
    [activeSessionId, backendOnline, authUser?.id, workspaceId, showToast]
  );

  const handleSubmitObjective = async ({ objective, attachments, buildId = null }) => {
    const targetBuild = buildId ? builds.find((build) => build.id === buildId) || null : null;
    let targetSessionId = activeSessionId;
    const nowIso = new Date().toISOString();

    if (!targetSessionId) {
      targetSessionId = `chat-${Date.now().toString(36)}`;
      if (backendOnline && authUser?.id) {
        try {
          const createdSession = await fetch('/api/v1/chat-sessions', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId, id: targetSessionId,
              projectId: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(activeProjectId || '') ? activeProjectId : null,
              title: objective.length > 56 ? `${objective.slice(0, 56)}...` : objective,
              createdAt: nowIso, updatedAt: nowIso
            })
          }).then(readProviderApiResponse);
          targetSessionId = createdSession.session.id;
        } catch (error) {
          showToast(error.message || 'Could not create a persistent chat session.', 'error');
          return false;
        }
      }
      setActiveSessionId(targetSessionId);
      setChatSessions((prev) => [
        {
          id: targetSessionId,
          projectId: activeProjectId,
          title: objective.length > 56 ? `${objective.slice(0, 56)}...` : objective,
          createdAt: nowIso,
          updatedAt: nowIso
        },
        ...prev
      ]);
    } else {
      if (backendOnline && authUser?.id) {
        try {
          await fetch(`/api/v1/chat-sessions/${encodeURIComponent(targetSessionId)}`, {
            method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId })
          }).then(readProviderApiResponse);
        } catch (error) {
          showToast(error.message || 'Could not update this chat session.', 'error');
          return false;
        }
      }
      setChatSessions((prev) =>
        prev.map((s) => (s.id === targetSessionId ? { ...s, updatedAt: nowIso } : s))
      );
    }

    const runId = `run-${Date.now().toString(36)}`;
    const runController = new AbortController();
    runControllersRef.current.set(runId, runController);

    const initialRun = {
      id: runId,
      workspaceId,
      sessionId: targetSessionId,
      projectId: activeProjectId,
      objective,
      buildId: targetBuild?.id || null,
      buildVersion: targetBuild?.currentVersion || null,
      routingStrategy,
      attachments,
      status: 'planning',
      createdAt: nowIso,
      tasks: [],
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      totalCost: null,
      finalOutput: '',
      error: null
    };

    setRuns((prev) => [initialRun, ...prev]);
    setActiveRunId(runId);
    emitEvent({
      projectId: activeProjectId,
      type: 'run_created',
      title: `Orchestration run started (${runId})`,
      detail: objective.slice(0, 90)
    });

    const updateRun = (updater) => {
      setRuns((prev) =>
        prev.map((r) => {
          if (r.id !== runId) return r;
          const next = typeof updater === 'function' ? updater(r) : { ...r, ...updater };
          return next;
        })
      );
    };

    try {
      if (!backendOnline || !authUser || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) {
        throw new Error('Sign in to a KEY workspace before starting a server-executed run.');
      }
      const serverProviders = providers.filter((provider) =>
        provider.enabled && provider.serverConnectionId && provider.workspaceId === workspaceId && provider.status === 'connected'
      );
      const providerTelemetry = buildProviderTelemetry(runs);
      const buildRequested = isBuildIntentObjective(objective) || Boolean(targetBuild);
      const directResponse = isDirectResponseIntent(objective, { attachments: attachments || [], buildUpdate: Boolean(targetBuild) });
      updateRun({ status: directResponse ? 'running' : 'planning', responseMode: directResponse ? 'direct' : 'orchestrated' });
      const plannerAgent = agents.find((a) => a.role === 'planner' && a.enabled) || agents[0];
      const plannerRoute = directResponse ? null : selectProviderRoute({ providerTelemetry,
        providers: serverProviders,
        agent: plannerAgent,
        task: { requiredCapabilities: ['planning', 'reasoning'], complexity: 'medium' },
        routingStrategy
      });

      if (!directResponse && !plannerRoute) {
        throw new Error('No eligible provider/model available for planning. Configure a provider in Providers & Models or BYOK Vault.');
      }
      const directAgent = agents.find((agent) => agent.enabled && agent.role === 'worker')
        || agents.find((agent) => agent.enabled && agent.role !== 'planner' && agent.role !== 'synthesizer')
        || agents[0];
      const fastProviders = serverProviders.map((provider) => ({
        ...provider,
        models: (provider.models || []).filter((model) => model.tier === 'fast' && model.enabled !== false)
      })).filter((provider) => provider.models.length > 0);
      const directRoute = directResponse ? selectProviderRoute({ providerTelemetry,
        providers: fastProviders.length ? fastProviders : serverProviders,
        agent: null,
        task: { requiredCapabilities: ['reasoning'], complexity: 'low' },
        routingStrategy: 'cost'
      }) : null;
      if (directResponse && !directRoute) {
        throw new Error('No connected fast-response model is available. Connect a provider in Providers & Models or BYOK Vault.');
      }

      const existingBuildContext = targetBuild
        ? [
            'Current standalone preview:\n' + String(targetBuild.htmlDoc || '').slice(0, 8000),
            'Existing project source files:\n' + JSON.stringify(targetBuild.sourceFiles || []).slice(0, 22000)
          ].join('\n\n')
        : '';

      const planPrompt = `Decompose the following user objective into 2 to 3 concrete, specialized sub-tasks forming a valid DAG.
Objective: "${objective}"
${
  targetBuild
    ? `UPDATE EXISTING APPLICATION (do not create a separate build): "${targetBuild.title}", current version ${targetBuild.currentVersion || 1}. Apply the user's requested changes to the existing implementation. Preserve unrelated working features and existing design. Return the complete updated project, not a patch. Keep unchanged source files and update only files required by the request. Existing project file paths: ${(targetBuild.sourceFiles || []).map((file) => file.path).join(', ') || 'single-file HTML artifact'}.`
    : ''
}
${
  buildRequested
    ? 'IMPORTANT: The user is asking to BUILD or update an application. Include an engineer task that outputs a complete project file tree. Include a self-contained index.html preview, then emit each source file in its own fenced code block with a relative path in the opening line (example: language path=src/App.jsx). Include required package/config files and preserve existing files during updates. Never output absolute paths or parent-directory segments.'
    : ''
}

Return ONLY valid JSON matching this schema:
{
  "tasks": [
    {
      "id": "T1",
      "title": "Short task title",
      "description": "Specific execution instructions",
      "role": "researcher" | "engineer" | "verifier",
      "complexity": "low" | "medium" | "high",
      "requiredCapabilities": ["analysis" | "coding" | "architecture" | "reasoning" | "verification"],
      "dependencies": []
    }
  ]
}`;

      let plannedTasks = directResponse ? [{
        id: 'T1',
        title: 'Direct response',
        description: [
          'Answer the user directly and naturally. This is a simple conversational request, not a multi-agent project.',
          'Be concise by default, answer the exact question, and do not add an unnecessary plan, headings, or lengthy breakdown.',
          'Use available project context only when it is directly relevant.',
          'User request: ' + objective
        ].join('\n'),
        role: 'responder',
        complexity: 'low',
        requiredCapabilities: ['reasoning'],
        dependencies: []
      }] : [];
      try {
        if (directResponse) throw Object.assign(new Error('Direct response does not require a planning call.'), { code: 'DIRECT_RESPONSE' });
        const planRes = await ProviderAdapter.generateCompletion({
          provider: plannerRoute.provider,
          model: plannerRoute.model,
          systemPrompt: plannerAgent.systemPrompt,
          userPrompt: planPrompt,
          jsonMode: true,
          signal: runController.signal
        });
        const cleanedJson = planRes.text.replace(/^```json\s*|\s*```$/g, '').trim();
        const parsed = JSON.parse(cleanedJson);
        if (Array.isArray(parsed.tasks) && parsed.tasks.length > 0) {
          plannedTasks = parsed.tasks.slice(0, 5);
        }
      } catch (planErr) {
        if (runController.signal.aborted || planErr.name === 'AbortError') throw planErr;
        if (directResponse) {
          // The single responder task above is the complete plan; no planner model call is made.
        } else plannedTasks = [
          {
            id: 'T1',
            title: 'Requirements & Domain Analysis',
            description: `Analyze requirements, constraints, and technical approach for: ${objective}`,
            role: 'researcher',
            complexity: 'medium',
            requiredCapabilities: ['analysis', 'reasoning'],
            dependencies: []
          },
          {
            id: 'T2',
            title: 'Core Architecture & Implementation',
            description: `Produce the complete technical solution and deliverables for: ${objective}`,
            role: 'engineer',
            complexity: 'high',
            requiredCapabilities: ['coding', 'architecture'],
            dependencies: ['T1']
          }
        ];
      }

      if (buildRequested) {
        plannedTasks = plannedTasks.map((task) => task.role === 'engineer'
          ? {
              ...task,
              description: String(task.description || '') + '\n\nBUILD OUTPUT CONTRACT: Return the complete project, not a patch. Include a self-contained index.html preview. Emit each project source file in its own fenced code block with a relative path in the opening line, for example: jsx path=src/App.jsx. Include all changed files and all required package/config files. During updates, preserve unchanged files and emit changed files with their complete contents. Never use absolute paths or parent-directory segments.' + (targetBuild ? '\n\nExisting build context:\n' + existingBuildContext : '')
            }
          : task);
      }

      if (runController.signal.aborted) {
        throw Object.assign(new Error('Run cancelled by user.'), { name: 'AbortError' });
      }

      const taskKeyMap = new Map(
        plannedTasks.map((task, index) => [task.id || `T${index + 1}`, `T${index + 1}`])
      );
      const hydratedTasks = plannedTasks.map((t, idx) => {
        const matchedAgent =
          (t.role === 'responder' ? directAgent : null) ||
          agents.find((a) => a.enabled && a.role === t.role) ||
          agents.find((a) => a.enabled && a.role !== 'planner' && a.role !== 'synthesizer') ||
          agents[0];
        return {
          id: `T${idx + 1}`,
          title: t.title || `Sub-task ${idx + 1}`,
          role: t.role || 'worker',
          description: t.description || objective,
          complexity: t.complexity || 'medium',
          requiredCapabilities: t.requiredCapabilities || ['reasoning'],
          dependencies: [...new Set((t.dependencies || []).map((key) => taskKeyMap.get(key)).filter((key) => key && key !== `T${idx + 1}`))],
          assignedAgentId: matchedAgent.id,
          assignedAgentName: matchedAgent.name,
          status: 'pending',
          output: '',
          verified: false,
          verificationNote: '',
          retries: 0,
          latencyMs: null,
          inputTokens: 0,
          outputTokens: 0,
          estimatedCost: null
        };
      });

      updateRun({ status: 'running', tasks: hydratedTasks });
      emitEvent({
        projectId: activeProjectId,
        type: directResponse ? 'direct_response_routed' : 'plan_generated',
        title: directResponse ? 'Direct response · one model, no planning' : `Execution DAG generated (${hydratedTasks.length} tasks)`,
        detail: directResponse ? `Fast route · ${routedTasks[0]?.modelId || 'selected model'}` : hydratedTasks.map((t) => `${t.id}: ${t.title}`).join(' · ')
      });

      const routedTasks = hydratedTasks.map((task) => {
        const agent = agents.find((item) => item.id === task.assignedAgentId) || agents[0];
        const route = directResponse ? directRoute : selectProviderRoute({ providerTelemetry,
          providers: serverProviders,
          agent,
          task,
          routingStrategy
        });
        if (!route?.provider?.serverConnectionId) {
          throw new Error('Every task needs an active provider credential session. Sessions renew while K.E.Y. is active and expire after 24 hours without renewal.');
        }
        task.providerId = route.provider.id;
        task.modelId = route.model.id;
        return task;
      });

      const synthAgent = directResponse ? null : agents.find((agent) => agent.role === 'synthesizer' && agent.enabled) || agents[0];
      const synthRoute = directResponse ? null : selectProviderRoute({ providerTelemetry,
        providers: serverProviders,
        agent: synthAgent,
        task: { requiredCapabilities: ['synthesis', 'summarization'], complexity: 'medium' },
        routingStrategy
      });
      if (!directResponse && !synthRoute?.provider?.serverConnectionId) {
        throw new Error('A connected server-vault provider is required for final synthesis.');
      }

      // Prefer a different model (and, when available, a different provider) for the final review.
      // If no distinct model is connected, keep the run usable and report structural-only verification.
      const verifierAgent = directResponse ? null
        : agents.find((agent) => agent.enabled && agent.role === 'verifier') || synthAgent || agents[0];
      const verifierProviders = directResponse ? [] : serverProviders.map((provider) => ({
        ...provider,
        models: (provider.models || []).filter((model) =>
          model.enabled !== false &&
          !(provider.id === synthRoute.provider.id && model.id === synthRoute.model.id)
        )
      })).filter((provider) => provider.models.length > 0);
      const verifierRoute = directResponse ? null : selectProviderRoute({ providerTelemetry,
        providers: verifierProviders,
        agent: verifierAgent,
        task: { requiredCapabilities: ['verification', 'reasoning', 'analysis'], complexity: 'high' },
        routingStrategy: 'quality'
      });

      const attachmentContext = (attachments || []).slice(0, 5).map((attachment) => ({
        name: String(attachment.name || 'Attachment').slice(0, 160),
        content: String(attachment.content || '').slice(0, 3000)
      }));
      const projectContext = activeProject ? {
        name: String(activeProject.name || '').slice(0, 160),
        description: String(activeProject.description || '').slice(0, 3000)
      } : null;

      const synthesisMemoryPackage = selectRelevantProjectMemories(projectMemories, {
        objective,
        taskTitle: 'Final synthesis',
        taskInstructions: 'Combine the verified specialist outputs into the final deliverable.',
        projectDescription: activeProject?.description,
        maxItems: 4,
        maxChars: 4200
      });
      const backendTasks = routedTasks.map((task) => {
        const agent = agents.find((item) => item.id === task.assignedAgentId) || agents[0];
        const memoryPackage = selectRelevantProjectMemories(projectMemories, {
          objective,
          taskTitle: task.title,
          taskInstructions: task.description,
          projectDescription: activeProject?.description,
          maxItems: 4,
          maxChars: 4200
        });
        const memoryContext = memoryPackage.items;
        return {
          key: task.id,
          title: String(task.title || 'Untitled task').slice(0, 200),
          instructions: [
            String(task.description || objective),
            targetBuild && task.role === 'engineer'
              ? `Update the existing application "${targetBuild.title}" in place. Preserve all existing working behavior outside the requested change. Current version: ${targetBuild.currentVersion || 1}. Existing source (may be truncated if unusually large):\n${String(targetBuild.htmlDoc || '').slice(0, 40000)}\nReturn the complete updated runnable HTML artifact.`
              : ''
          ].filter(Boolean).join('\n\n').slice(0, 50000),
          providerConnectionId: serverProviders.find((provider) => provider.id === task.providerId)?.serverConnectionId,
          modelId: task.modelId,
          dependsOn: task.dependencies || [],
          input: directResponse ? {
            modelId: task.modelId,
            maxOutputTokens: 1024,
            agentRole: 'responder',
            agentName: String(directAgent?.name || 'Responder').slice(0, 120),
            agentInstructions: String(directAgent?.systemPrompt || '').slice(0, 8000),
            project: projectContext,
            memories: memoryContext,
            memoryContextMeta: {
              strategy: memoryPackage.selectionStrategy,
              selectedCount: memoryPackage.selectedCount,
              estimatedTokens: memoryPackage.estimatedTokens,
              characterCount: memoryPackage.characterCount
            },
            attachments: attachmentContext,
            fallbackRoutes: buildFallbackRoutes({ providers: serverProviders, agent: directAgent, task, routingStrategy, providerTelemetry, primaryProviderId: task.providerId })
          } : {
            modelId: task.modelId,
            requiredCapabilities: task.requiredCapabilities || [],
            complexity: task.complexity || 'medium',
            agentRole: agent?.role || 'worker',
            agentName: String(agent?.name || task.role || 'Specialist').slice(0, 120),
            agentInstructions: String(agent?.systemPrompt || '').slice(0, 8000),
            project: projectContext,
            memories: memoryContext,
            memoryContextMeta: {
              strategy: memoryPackage.selectionStrategy,
              selectedCount: memoryPackage.selectedCount,
              estimatedTokens: memoryPackage.estimatedTokens,
              characterCount: memoryPackage.characterCount
            },
            attachments: attachmentContext,
            fallbackRoutes: buildFallbackRoutes({ providers: serverProviders, agent, task, routingStrategy, providerTelemetry, primaryProviderId: task.providerId })
          }
        };
      });

      if (!directResponse) backendTasks.push({
        key: 'final_synthesis',
        title: 'Final synthesis',
        instructions: [
          'Synthesize the completed specialist outputs into one clear, accurate final deliverable for the original objective.',
          'Preserve important implementation details and distinguish confirmed results from assumptions.',
          buildRequested ? 'If the objective asks for a build, preserve the complete runnable HTML/CSS/JS artifact in a fenced code block.' : ''
        ].filter(Boolean).join(' '),
        providerConnectionId: synthRoute.provider.serverConnectionId,
        modelId: synthRoute.model.id,
        dependsOn: routedTasks.map((task) => task.id),
        input: {
          modelId: synthRoute.model.id,
          providerType: synthRoute.provider.typeId,
          agentRole: 'synthesizer',
          agentName: String(synthAgent?.name || 'Synthesizer').slice(0, 120),
          agentInstructions: String(synthAgent?.systemPrompt || '').slice(0, 8000),
          project: projectContext,
          memories: synthesisMemoryPackage.items,
          memoryContextMeta: {
            strategy: synthesisMemoryPackage.selectionStrategy,
            selectedCount: synthesisMemoryPackage.selectedCount,
            estimatedTokens: synthesisMemoryPackage.estimatedTokens,
            characterCount: synthesisMemoryPackage.characterCount
          },
          objective,
          buildRequested,
          outputFormat: 'markdown',
          fallbackRoutes: buildFallbackRoutes({ providers: serverProviders, agent: synthAgent, task: { requiredCapabilities: ['synthesis', 'summarization'], complexity: 'medium' }, routingStrategy, providerTelemetry, primaryProviderId: synthRoute.provider.id })
        }
      });

      const includeVerifierTask = !directResponse && Boolean(verifierRoute?.provider?.serverConnectionId) && backendTasks.length < 30;
      if (includeVerifierTask) {
        backendTasks.push({
          key: 'final_verification',
          title: 'Independent model review',
          instructions: [
            'Review the original objective, the final synthesis, and the completed specialist evidence supplied in dependencies.',
            'Act as a skeptical independent reviewer. Do not rewrite the deliverable and do not assume the synthesis is correct.',
            'Check up to 8 concrete acceptance criteria derived from the objective. Cite specific evidence from the supplied outputs for every check.',
            'If evidence is missing, ambiguous, contradictory, or marked output_truncated, use status "uncertain" and verdict "needs_review". Never invent evidence.',
            'Return ONLY JSON: {"verdict":"pass|fail|needs_review","summary":"brief assessment","checks":[{"criterion":"specific criterion","status":"pass|fail|uncertain","evidence":"specific evidence or what is missing"}]}.',
            'Use verdict "pass" only when every check passes with direct evidence. Use "fail" when a required criterion is demonstrably unmet. Otherwise use "needs_review".'
          ].join(' '),
          providerConnectionId: verifierRoute.provider.serverConnectionId,
          modelId: verifierRoute.model.id,
          dependsOn: [...routedTasks.map((task) => task.id), 'final_synthesis'],
          input: {
            modelId: verifierRoute.model.id,
            providerType: verifierRoute.provider.typeId,
            agentRole: 'verifier',
            agentName: String(verifierAgent?.name || 'Independent reviewer').slice(0, 120),
            agentInstructions: String(verifierAgent?.systemPrompt || '').slice(0, 8000),
            maxOutputTokens: 1400,
            objective,
            outputFormat: 'strict_json',
            fallbackRoutes: buildFallbackRoutes({ providers: verifierProviders, agent: verifierAgent, task: { requiredCapabilities: ['verification', 'reasoning', 'analysis'], complexity: 'high' }, routingStrategy: 'quality', providerTelemetry, primaryProviderId: verifierRoute.provider.id })
          }
        });
      }

      const createResponse = await fetch('/api/v1/runs', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `key-${runId}`
        },
        body: JSON.stringify({
          workspaceId,
          projectId: /^[0-9a-f-]{36}$/i.test(activeProjectId || '') ? activeProjectId : null,
          chatSessionId: targetSessionId,
          objective,
          idempotencyKey: `key-${runId}`,
          concurrency: maxConcurrency,
          tasks: backendTasks
        })
      });
      const created = await readProviderApiResponse(createResponse);
      const backendRunId = created.run.id;
      updateRun({ backendRunId, status: created.run.status });
      if (runController.signal.aborted) {
        fetch(`/api/v1/runs/${encodeURIComponent(backendRunId)}/cancel`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId })
        }).catch(() => {});
        throw Object.assign(new Error('Run cancelled by user.'), { name: 'AbortError' });
      }
      const taskTemplates = new Map([
        ...routedTasks.map((task) => [task.id, task]),
        ...(directResponse ? [] : [['final_synthesis', {
          id: 'final_synthesis',
          title: 'Final synthesis',
          role: 'synthesizer',
          assignedAgentName: synthAgent?.name || 'Synthesizer',
          providerId: synthRoute.provider.id,
          modelId: synthRoute.model.id,
          requiredCapabilities: ['synthesis', 'summarization'],
          dependencies: routedTasks.map((task) => task.id),
          verified: false,
          verificationNote: 'Independent verification has not run.'
        }], ...(includeVerifierTask ? [['final_verification', {
          id: 'final_verification',
          title: 'Independent model review',
          role: 'reviewer',
          assignedAgentName: verifierAgent?.name || 'Independent reviewer',
          providerId: verifierRoute.provider.id,
          modelId: verifierRoute.model.id,
          requiredCapabilities: ['verification', 'reasoning', 'analysis'],
          dependencies: [...routedTasks.map((task) => task.id), 'final_synthesis'],
          verified: false,
          verificationNote: 'Independent model review is pending.'
        }]] : [])] )
      ]);

      const mapBackendTask = (row) => {
        const template = taskTemplates.get(row.task_key) || {};
        const result = row.result && typeof row.result === 'object' ? row.result : {};
        const actualConnectionId = result.providerConnectionId || row.assigned_provider_connection_id;
        const provider = serverProviders.find((item) => item.serverConnectionId === actualConnectionId);
        const actualModelId = result.model || template.modelId;
        const usageReported = Number.isFinite(result.inputTokens) && Number.isFinite(result.outputTokens);
        const inputTokens = usageReported ? result.inputTokens : null;
        const outputTokens = usageReported ? result.outputTokens : null;
        const estimatedCost = null; // Cost is sourced from immutable server usage-event pricing only.
        return {
          ...template,
          id: row.task_key,
          backendTaskId: row.id,
        createdAt: row.created_at || template.createdAt,
        updatedAt: row.updated_at || template.updatedAt,
          title: row.title,
          providerId: provider?.id || result.provider || template.providerId || null,
          providerConnectionId: actualConnectionId || null,
          modelId: actualModelId || null,
          fallbackUsed: Boolean(result.fallbackUsed),
          status: row.status === 'ready' ? 'pending' : row.status,
          output: result.text || result.output || result.error?.message || result.verificationError?.message || '',
        errorCode: result.error?.code || result.verificationError?.code || null,
          inputTokens,
          outputTokens,
          usageReported,
          latencyMs: Number(result.latencyMs) || null,
          estimatedCost,
          retries: Math.max(0, (Number(row.attempt_count) || 0) - 1),
          verified: false,
          verificationNote: row.task_key === 'final_verification'
            ? (result.verificationError ? 'Independent review unavailable; the deliverable was preserved.' : 'Independent model review completed; see the run verification summary.')
            : 'Independent verification has not run.'
        };
      };

      const refreshBackendRun = async () => {
        const response = await fetch(
          `/api/v1/runs/${encodeURIComponent(backendRunId)}?workspaceId=${encodeURIComponent(workspaceId)}`,
          { credentials: 'include', signal: runController.signal }
        );
        const snapshot = await readProviderApiResponse(response);
        const mappedTasks = (snapshot.tasks || []).map(mapBackendTask);
        const synthesis = mappedTasks.find((task) => task.id === 'final_synthesis');
        const finalOutput = synthesis?.output || (directResponse ? mappedTasks.find((task) => task.id !== 'final_synthesis')?.output : '') || '';
        const reportedTasks = mappedTasks.filter((task) => task.usageReported);
        const inputTokens = reportedTasks.reduce((sum, task) => sum + task.inputTokens, 0);
        const outputTokens = reportedTasks.reduce((sum, task) => sum + task.outputTokens, 0);
        const totalCost = null;
        updateRun({
          backendRunId,
          status: snapshot.run.status,
          pausedAt: snapshot.run.pausedAt || null,
          tasks: mappedTasks,
          events: snapshot.events || [],
          finalOutput,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          totalCost,
          backendResult: snapshot.run.result || null
        });
        return { status: snapshot.run.status, tasks: mappedTasks, finalOutput, result: snapshot.run.result || null };
      };

      updateRun({
        backendRunId,
        status: created.run.status,
        pausedAt: created.run.pausedAt || null,
        tasks: (created.tasks || []).map(mapBackendTask)
      });
      emitEvent({
        projectId: activeProjectId,
        type: 'backend_run_queued',
        title: 'Run accepted by KEY execution service',
        detail: directResponse
          ? 'One response task persisted; planning and synthesis were skipped.'
          : `${backendTasks.length} tasks persisted for background execution.`
      });

      let latestSnapshot;
      try {
        latestSnapshot = await refreshBackendRun();
      } catch {
        latestSnapshot = { status: created.run.status, tasks: [], finalOutput: '', result: null };
      }
      if (latestSnapshot.status !== 'completed' && latestSnapshot.status !== 'failed' && latestSnapshot.status !== 'cancelled') {
        await new Promise((resolve, reject) => {
          let finished = false;
          let checking = false;
          let stream = null;
          let pollTimer = null;
          const finish = (error) => {
            if (finished) return;
            finished = true;
            stream?.close();
            if (pollTimer) clearInterval(pollTimer);
            runController.signal.removeEventListener('abort', onAbort);
            if (error) reject(error);
            else resolve();
          };
          const onAbort = () => finish(Object.assign(new Error('Run cancelled by user.'), { name: 'AbortError' }));
          const checkStatus = async () => {
            if (finished || checking) return;
            checking = true;
            try {
              latestSnapshot = await refreshBackendRun();
              if (['completed', 'failed', 'cancelled'].includes(latestSnapshot.status)) finish();
            } catch (error) {
              if (runController.signal.aborted || error.name === 'AbortError') finish(error);
            } finally {
              checking = false;
            }
          };
          runController.signal.addEventListener('abort', onAbort, { once: true });
          if (typeof EventSource !== 'undefined') {
            stream = new EventSource(
              `/api/v1/runs/${encodeURIComponent(backendRunId)}/events?workspaceId=${encodeURIComponent(workspaceId)}`,
              { withCredentials: true }
            );
            stream.addEventListener('run_event', (message) => {
              try {
                const event = JSON.parse(message.data);
                emitEvent({
                  projectId: activeProjectId,
                  type: event.type,
                  title: event.message || event.type,
                  detail: event.payload?.taskKey || ''
                });
              } catch {
                // Ignore malformed event payloads; the snapshot remains authoritative.
              }
              void checkStatus();
            });
            stream.onerror = () => void checkStatus();
          }
          pollTimer = setInterval(() => void checkStatus(), 2500);
          void checkStatus();
        });
      }

      if (runController.signal.aborted) {
        throw Object.assign(new Error('Run cancelled by user.'), { name: 'AbortError' });
      }
      if (latestSnapshot.status === 'failed') {
        throw new Error(latestSnapshot.result?.error?.message || 'A task failed and the backend stopped the run.');
      }
      if (latestSnapshot.status === 'cancelled') {
        throw Object.assign(new Error('Run cancelled by user.'), { name: 'AbortError' });
      }
      if (latestSnapshot.status !== 'completed') {
        throw new Error('The backend did not return a completed run state.');
      }
      if (!latestSnapshot.finalOutput) {
        throw new Error(directResponse
          ? 'The direct response task completed without returning text.'
          : 'All tasks completed, but the final synthesis task returned no output.');
      }

      const extractedBuild = extractRunnableBuildArtifact({
        objective,
        runId,
        projectId: activeProjectId,
        markdownText: latestSnapshot.finalOutput,
        taskOutputs: latestSnapshot.tasks.filter((task) => task.id !== 'final_synthesis').map((task) => task.output)
      });
      if (extractedBuild) {
        const nextSourceFiles = mergeBuildSourceFiles(targetBuild?.sourceFiles || [], extractedBuild.sourceFiles || []);
        try {
          if (targetBuild) {
            const response = await fetch(`/api/v1/builds/${encodeURIComponent(targetBuild.id)}/versions`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId,
                baseVersion: targetBuild.currentVersion || 1,
                sourceRunId: backendRunId,
                changeRequest: objective,
                changeSummary: latestSnapshot.finalOutput.replace(/[#*`]/g, '').slice(0, 500) || 'Update applied',
                language: extractedBuild.language,
                htmlDoc: extractedBuild.htmlDoc,
                sourceFiles: nextSourceFiles
              })
            });
            const saved = await readProviderApiResponse(response);
            setBuilds((previous) => previous.map((build) => build.id === targetBuild.id
              ? {
                  ...build,
                  title: saved.build.title,
                  htmlDoc: saved.version.htmlDoc,
                  language: saved.version.language,
                  sourceFiles: saved.version.sourceFiles || nextSourceFiles,
                  currentVersion: saved.build.currentVersion,
                  updatedAt: saved.build.updatedAt,
                  versions: [saved.version, ...(build.versions || [])]
                }
              : build));
            setSelectedBuildId(targetBuild.id);
            setBuildUpdateTargetId(null);
            showToast(`Updated "${targetBuild.title}" in the same build · v${saved.build.currentVersion}.`, 'success');
          } else {
            const response = await fetch('/api/v1/builds', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId,
                projectId: /^[0-9a-f-]{36}$/i.test(activeProjectId || '') ? activeProjectId : null,
                title: extractedBuild.title,
                objective,
                sourceRunId: backendRunId,
                language: extractedBuild.language,
                htmlDoc: extractedBuild.htmlDoc,
                sourceFiles: extractedBuild.sourceFiles || []
              })
            });
            const saved = await readProviderApiResponse(response);
            const published = {
              ...extractedBuild,
              sourceFiles: saved.version.sourceFiles || extractedBuild.sourceFiles || [],
              id: saved.build.id,
              projectId: saved.build.projectId || activeProjectId,
              currentVersion: saved.build.currentVersion,
              updatedAt: saved.build.updatedAt,
              versions: [saved.version]
            };
            setBuilds((previous) => [published, ...previous]);
            setSelectedBuildId(published.id);
            showToast(`Build "${published.title}" published to My Builds.`, 'success');
          }
        } catch (buildSaveError) {
          if (targetBuild) {
            showToast(buildSaveError.message || 'The update ran, but the new version could not be saved. The previous version is unchanged.', 'error');
          } else {
            const localOnlyBuild = { ...extractedBuild, localOnly: true, currentVersion: 1 };
            setBuilds((previous) => [localOnlyBuild, ...previous]);
            setSelectedBuildId(localOnlyBuild.id);
            showToast('Build preview created locally, but could not sync to workspace storage.', 'error');
          }
        }
      }


      setMemories((prev) => [
        {
          id: `mem-${Date.now()}`,
          projectId: activeProjectId,
          category: 'discovery',
          title: `Run ${runId}: ${objective.slice(0, 64)}`,
          summary: latestSnapshot.finalOutput.replace(/[#*`]/g, '').slice(0, 260) + '...',
          source: `KEY Supervisor Synthesis (${backendRunId})`,
          createdAt: new Date().toISOString()
        },
        ...prev
      ]);

      emitEvent({
        projectId: activeProjectId,
        type: 'run_completed',
        title: `Orchestration run completed (${backendRunId})`,
        detail: `${latestSnapshot.tasks.filter((task) => task.status === 'completed').length}/${latestSnapshot.tasks.length} tasks completed · independent verification pending`
      });
      return true;
    } catch (err) {
      const isCancelled = runController.signal.aborted || err.name === 'AbortError';
      updateRun({
        status: isCancelled ? 'cancelled' : 'failed',
        error: isCancelled ? 'Orchestration run cancelled by user.' : err.message || 'Orchestration execution failed.'
      });
      emitEvent({
        projectId: activeProjectId,
        type: isCancelled ? 'run_cancelled' : 'run_failed',
        title: isCancelled ? `Run cancelled (${runId})` : `Run failed (${runId})`,
        detail: err.message
      });
      return false;
    } finally {
      runControllersRef.current.delete(runId);
    }
  };

  const handleRetryRun = async (runId) => {
    const runToRetry = runs.find((run) => run.id === runId);

    if (!runToRetry) {
      showToast('Run not found for retry.', 'error');
      return;
    }

    showToast(`Starting a new orchestration run from ${runId}...`, 'info');

    await handleSubmitObjective({
      objective: runToRetry.objective,
      attachments: runToRetry.attachments || [],
      buildId: runToRetry.buildId || null
    });
  };

  const navItems = [
    { id: 'orchestrator', label: 'Orchestrator', icon: Command },
    { id: 'my-builds', label: 'My Builds', icon: Box, count: projectBuilds.length },
    { id: 'tasks', label: 'Tasks & Topology', icon: Network, count: activeRun?.tasks?.length || 0 },
    { id: 'agents', label: 'Agents', icon: Bot, count: agents.filter((a) => a.enabled).length },
    {
      id: 'providers',
      label: 'Providers & Models',
      icon: Server,
      count: providers.filter((p) => p.enabled && (p.status === 'connected' || p.status === 'tested')).length
    },
    { id: 'skills-plugins', label: 'GitHub Skills & Plugins', icon: Github },
    { id: 'help', label: 'Help Center', icon: CircleHelp },
    { id: 'memory', label: 'Shared Memory', icon: Database, count: projectMemories.length },
    { id: 'history', label: 'Chat History', icon: History, count: chatSessions.length },
    { id: 'usage', label: 'Usage & Cost', icon: TrendingUp },
    { id: 'observability', label: 'SRE & Telemetry', icon: Activity },
    { id: 'projects', label: 'Projects', icon: Folder },
    { id: 'legal', label: 'Legal & Privacy', icon: Scale },
    { id: 'settings', label: 'Settings', icon: Settings }
  ];

  const currentNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Orchestrator';
  const navGroups = [
    { label: 'Workspace', ids: ['orchestrator', 'my-builds', 'projects'] },
    { label: 'Execution', ids: ['tasks', 'agents', 'providers', 'memory'] },
    { label: 'Insights', ids: ['history', 'usage', 'observability'] },
    { label: 'Account', ids: ['settings', 'help', 'legal'] }
  ].map((group) => ({ ...group, items: group.ids.map((id) => navItems.find((item) => item.id === id)).filter(Boolean) }));

  return !authCheckComplete ? (
    <main className="min-h-[100dvh] bg-key-canvas text-key-muted flex items-center justify-center" role="status" aria-live="polite">
      <span className="text-xs">Checking your session…</span>
    </main>
  ) : authServiceUnavailable ? (
    <main className="min-h-[100dvh] bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" role="alert">
        <div className="mb-3 flex items-center gap-2 text-amber-700">
          <AlertCircle className="h-5 w-5" />
          <h1 className="text-base font-semibold">K.E.Y is temporarily unavailable</h1>
        </div>
        <p className="text-sm leading-6 text-slate-600">We couldn't verify your secure session because the authentication service could not be reached. Your session has not been deleted. Please check your connection and try again.</p>
        <button type="button" onClick={() => { setAuthServiceUnavailable(false); setAuthCheckComplete(false); setAuthRetryKey((value) => value + 1); }} className="mt-5 min-h-11 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900">Retry connection</button>
      </section>
    </main>
  ) : !authUser ? (
    <AuthAccountModal
      isOpen
      fullPage
      onClose={() => {}}
      authUser={null}
      onAuthSuccess={setAuthUser}
      onOpenLegal={() => {}}
      showToast={showToast}
    />
  ) : (
    <div data-theme={theme} className={`key-app key-app--${activeTab === 'orchestrator' ? 'orchestration' : 'workspace'} h-[100dvh] w-screen max-w-full overflow-hidden flex flex-row bg-key-canvas text-key-ink`}>
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex items-stretch bg-slate-900/35 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            ref={mobileNavPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Main navigation"
            className="key-mobile-nav w-64 max-w-[82vw] h-full bg-key-sidebar border-r border-key-border p-3 flex flex-col justify-between overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2 py-1.5 border-b border-key-border">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden">
                  <img src="/key-logo.svg" alt="K.E.Y." className="w-7 h-7 object-contain" />
                </div>
                <span className="text-sm font-semibold text-slate-900">K.E.Y.</span>
              </div>
              <button ref={mobileNavCloseRef} type="button" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation" className="p-1.5 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => { handleNewChat(); setMobileNavOpen(false); }}
              className="key-primary-action w-full flex items-center justify-center gap-2 px-3 py-2 rounded-control bg-key-primary text-white text-xs font-medium transition"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>

            <nav aria-label="Workspace sections" className="space-y-4 w-full">
              {navGroups.map((group) => (
                <div key={group.label} className="space-y-1">
                  <h2 className="px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{group.label}</h2>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => { setActiveTab(item.id); setMobileNavOpen(false); }}
                        aria-current={active ? 'page' : undefined}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-control text-sm font-medium transition-colors ${
                          active ? 'bg-key-selection text-key-primary' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count != null && <span className="font-mono text-[10px] text-slate-500 tabular-nums">{item.count}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      <aside
        className={`hidden lg:flex flex-col justify-between bg-key-sidebar border-r border-key-border transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
          <div className="p-3 space-y-3 overflow-y-auto flex-1 min-h-0">
          <div className="flex items-center justify-between px-1.5 py-1 border-b border-key-border">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 overflow-hidden">
                <img src="/key-mark.svg" alt="K.E.Y." className="w-full h-full object-contain" />
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">K.E.Y.</div>
                  <div className="text-[10px] text-slate-500 truncate">Workspace</div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
              className="p-1.5 rounded-md hover:text-slate-700 hover:bg-slate-100 transition-colors"
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {sidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            title="Start a new chat thread"
            className="key-primary-action w-full flex items-center justify-center gap-2 px-3 py-2 rounded-control bg-key-primary text-white text-xs font-medium transition"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>New Chat</span>}
          </button>

          <nav aria-label="Workspace sections" className="space-y-3">
            {navGroups.map((group) => (
              <div key={group.label} className="space-y-0.5">
                {!sidebarCollapsed && <h2 className="px-3 pt-1 pb-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-slate-500">{group.label}</h2>}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-control text-[12px] font-medium transition-colors ${
                        active ? 'bg-key-selection text-key-primary' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!sidebarCollapsed && item.count != null && <span className="font-mono text-[10px] text-slate-500 tabular-nums">{item.count}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {!sidebarCollapsed && chatSessions.length > 0 && (
            <div className="pt-2.5 border-t border-slate-100 space-y-1">
              <div className="flex items-center justify-between px-2.5 py-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Recent Chats
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className="text-[10px] text-blue-600 hover:underline font-medium"
                >
                  View all
                </button>              </div>
              <div className="space-y-0.5">
                {chatSessions.slice(0, 6).map((sess) => {
                  const isCurrent = sess.id === activeSessionId && activeTab === 'orchestrator';
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => handleOpenSession(sess.id, sess.projectId)}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[11.5px] transition ${
                        isCurrent
                          ? 'bg-key-selection text-key-ink font-medium'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <MessageSquare className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{sess.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="p-3 border-t border-slate-100 space-y-2">
          {!sidebarCollapsed && (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 text-[11px] flex items-center justify-between text-slate-500 tabular-nums">
              <span>Reported Session Tokens</span>
              <span className="font-mono font-semibold text-slate-800">
                {Object.values(sessionMetrics)
                  .reduce((s, m) => s + (m.tokens || 0), 0)
                  .toLocaleString()}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setVaultOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-2.5 py-2 rounded-control bg-key-ink hover:bg-slate-800 text-white text-xs font-medium transition"
          >
            <Key className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            {!sidebarCollapsed && <span>BYOK Vault</span>}
          </button>
        </div>
      </aside>

        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-key-canvas">
          <header className="key-app-header h-12 px-4 sm:px-6 bg-white/85 backdrop-blur-md border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0 z-20">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                ref={mobileNavTriggerRef}
                onClick={() => setMobileNavOpen(true)}
                aria-expanded={mobileNavOpen}
                className="lg:hidden min-h-9 min-w-9 p-2 rounded-control bg-key-sidebar text-slate-700 shrink-0"
                aria-label="Open navigation"
              >
              <Menu className="w-4 h-4" />
            </button>

            <select
              aria-label="Select active project"
              value={activeProjectId}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="px-2.5 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-xs font-medium text-key-ink max-w-[110px] sm:max-w-[200px] truncate focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <ChevronRight className="hidden sm:block w-3.5 h-3.5 text-slate-300 shrink-0" />
            <span className="hidden sm:inline text-xs font-semibold text-slate-900 truncate">{currentNavLabel}</span>
            <div
              className={`key-shell-status hidden md:inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-medium ${backendOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
              role="status"
              aria-live="polite"
              title={backendOnline ? (authUser ? 'Backend is online and this account is signed in.' : 'Backend is online. Sign in to sync workspace data.') : 'Backend is unavailable; browser standalone mode is active.'}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${backendOnline ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              <span>{backendOnline ? (authUser ? 'Workspace connected' : 'API online') : 'Standalone mode'}</span>
            </div>
            {activeRun && activeTab === 'orchestrator' && (
              <div className="hidden md:block">
                <RunStatusBadge status={activeRun.status} />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-xs font-medium text-slate-700 transition"
            >
              <span aria-hidden="true">{theme === 'dark' ? '☼' : '◐'}</span>
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('legal')}
              className="hidden xl:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-[11px] font-medium text-slate-600 transition"
              title="Privacy Policy, Terms & GDPR Rights"
            >
              <Scale className="w-3 h-3 text-slate-500" />
              <span>Legal</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-xs font-medium text-slate-700 transition"
              title="Start new chat"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden md:inline">New Chat</span>
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-[11px] text-slate-500 transition"
            >
              <Search className="w-3 h-3" />
              <span>Search</span>
              <kbd className="font-mono text-[10px] text-slate-400">⌘K</kbd>
            </button>

            <button
              type="button"
              onClick={() => setVaultOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-control bg-key-sidebar hover:bg-key-selection text-xs font-medium text-slate-700 transition"
            >
              <Shield className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Vault</span>
              <span className="font-mono text-[10px] px-1.5 rounded-full bg-key-primary text-white tabular-nums">
                {eligibleModelCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-key-ink hover:bg-slate-800 text-white text-xs font-medium transition"
              title="Account & 18+ Verification"
            >
              <UserCheck className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden md:inline truncate max-w-[110px]">
                {authUser ? authUser.name || authUser.email : 'Sign In · 18+'}
              </span>
            </button>
          </div>
        </header>

        {activeTab === 'orchestrator' ? (
          <OrchestratorWorkspace
            activeProject={activeProject}
            runs={sessionRuns}
            builds={projectBuilds}
            buildUpdateTarget={buildUpdateTarget}
            onOpenBuild={(buildId) => {
              setSelectedBuildId(buildId);
              setActiveTab('my-builds');
            }}
            activeRun={activeRun}
            onSelectRun={setActiveRunId}
            onSubmitObjective={handleSubmitObjective}
            onCancelRun={handleCancelRun}
            onPauseRun={handlePauseRun}
            onResumeRun={handleResumeRun}
            onRetryRun={handleRetryRun}
            routingStrategy={routingStrategy}
            setRoutingStrategy={setRoutingStrategy}
            projectMemoriesCount={projectMemories.length}
            eligibleModelCount={eligibleModelCount}
            sessionTokensTotal={Object.values(sessionMetrics).reduce((s, m) => s + (m.tokens || 0), 0)}
            onInspectTask={setInspectedTask}
            onOpenVault={() => setVaultOpen(true)}
          />
        ) : (
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 min-w-0 bg-key-canvas">
            <div className="max-w-6xl mx-auto min-w-0">
              {activeTab === 'my-builds' && (
                <MyBuildsWorkspace
                  builds={projectBuilds}
                  selectedBuildId={selectedBuildId}
                  onSelectBuild={setSelectedBuildId}
                  onDeleteBuild={async (id) => {
                    const build = builds.find((item) => item.id === id);
                    if (build && !build.localOnly) {
                      try {
                        await fetch(`/api/v1/builds/${encodeURIComponent(id)}`, {
                          method: 'DELETE',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ workspaceId })
                        }).then(readProviderApiResponse);
                      } catch (error) {
                        showToast(error.message || 'Unable to archive this build.', 'error');
                        return;
                      }
                    }
                    setBuilds((prev) => prev.filter((b) => b.id !== id));
                    showToast('Build removed from My Builds.', 'info');
                  }}
                  onGoToOrchestrator={() => { setBuildUpdateTargetId(null); setActiveTab('orchestrator'); }}
                  onUpdateBuild={async (id) => {
                    let build = builds.find((item) => item.id === id);
                    if (!build) return;
                    if (build.localOnly) {
                      try {
                        const saved = await fetch('/api/v1/builds', {
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            workspaceId,
                            title: build.title,
                            objective: build.objective || 'Imported local build',
                            language: build.language || 'html',
                            htmlDoc: build.htmlDoc,
                            sourceFiles: build.sourceFiles || []
                          })
                        }).then(readProviderApiResponse);
                        const migrated = {
                          ...build,
                          id: saved.build.id,
                          workspaceId,
                          localOnly: false,
                          sourceFiles: saved.version.sourceFiles || build.sourceFiles || [],
                          currentVersion: saved.build.currentVersion,
                          updatedAt: saved.build.updatedAt,
                          versions: [saved.version]
                        };
                        setBuilds((previous) => previous.map((item) => item.id === id ? migrated : item));
                        build = migrated;
                      } catch (error) {
                        showToast(error.message || 'Unable to move this local build into workspace storage.', 'error');
                        return;
                      }
                    }
                    setBuildUpdateTargetId(build.id);
                    setSelectedBuildId(build.id);
                    setActiveTab('orchestrator');
                  }}
                  onRestoreVersion={async (id, version) => {
                    const build = builds.find((item) => item.id === id);
                    if (!build || build.localOnly) {
                      showToast('Version restore is available after this build is saved to the workspace.', 'error');
                      return;
                    }
                    try {
                      const restored = await fetch(`/api/v1/builds/${encodeURIComponent(id)}/restore`, {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ workspaceId, version, baseVersion: build.currentVersion || 1 })
                      }).then(readProviderApiResponse);
                      setBuilds((previous) => previous.map((item) => item.id === id ? {
                        ...item,
                        htmlDoc: restored.version.htmlDoc,
                        language: restored.version.language,
                        sourceFiles: restored.version.sourceFiles || [],
                        currentVersion: restored.build.currentVersion,
                        updatedAt: restored.build.updatedAt,
                        versions: [restored.version, ...(item.versions || [])]
                      } : item));
                      showToast(`Restored version ${version} as new version ${restored.build.currentVersion}.`, 'success');
                    } catch (error) {
                      showToast(error.message || 'Unable to restore this version.', 'error');
                    }
                  }}
                  showToast={showToast}
                />
              )}

              {activeTab === 'tasks' && (
                <TasksAndTopologyWorkspace
                  activeRun={activeRun}
                  agents={agents}
                  providers={providers}
                  onInspectTask={setInspectedTask}
                />
              )}

              {activeTab === 'agents' && (
                <AgentsManagementWorkspace
                  agents={agents}
                  onAgentsChange={async (nextAgents) => {
                    const previousAgents = agents;
                    setAgents(nextAgents);
                    if (!backendOnline || !authUser || !/^[0-9a-f-]{36}$/i.test(workspaceId)) return true;
                    try {
                      const previousById = new Map(previousAgents.map((agent) => [agent.id, agent]));
                      const persisted = [];
                      for (const agent of nextAgents) {
                        const payload = {
                          workspaceId,
                          name: String(agent.name || 'Specialist').slice(0, 120),
                          role: String(agent.role || 'worker').slice(0, 64),
                          modelId: agent.preferredModelId && agent.preferredModelId !== 'auto' ? agent.preferredModelId : null,
                          capabilities: Array.isArray(agent.capabilities) ? agent.capabilities.slice(0, 40) : [],
                          status: agent.enabled === false ? 'disabled' : 'idle',
                          configuration: {
                            description: String(agent.description || '').slice(0, 500),
                            systemPrompt: String(agent.systemPrompt || '').slice(0, 12000),
                            runtimeType: ['native', 'tool', 'mcp'].includes(agent.runtimeType) ? agent.runtimeType : 'native',
                            preferredProviderId: String(agent.preferredProviderId || 'auto').slice(0, 200),
                            preferredModelId: String(agent.preferredModelId || 'auto').slice(0, 200)
                          }
                        };
                        const isPersisted = /^[0-9a-f-]{36}$/i.test(agent.id || '');
                        const changed = JSON.stringify(previousById.get(agent.id)) !== JSON.stringify(agent);
                        if (isPersisted && !changed) { persisted.push(agent); continue; }
                        const response = await fetch(isPersisted
                          ? `/api/v1/workspace/agents/${encodeURIComponent(agent.id)}`
                          : '/api/v1/workspace/agents', {
                          method: isPersisted ? 'PATCH' : 'POST',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify(payload)
                        });
                        const data = await readProviderApiResponse(response);
                        if (data.agent) persisted.push({
                          ...agent,
                          id: data.agent.id,
                          enabled: !['disabled', 'paused'].includes(data.agent.status)
                        });
                      }
                      if (persisted.length === nextAgents.length) setAgents(persisted);
                      showToast('Specialist configuration saved to your workspace.', 'success');
                      return true;
                    } catch (error) {
                      setAgents(previousAgents);
                      showToast(error.message || 'Could not save specialist configuration.', 'error');
                      return false;
                    }
                  }}
                  providers={providers}
                  showToast={showToast}
                />
              )}

              {activeTab === 'providers' && (
                <ProvidersAndIntegrationsStudio
                  workspaceId={workspaceId}
                  authUser={authUser}
                  providers={providers}
                  setProviders={setProviders}
                  showToast={showToast}
                  emitEvent={(evt) => emitEvent({ projectId: activeProjectId, ...evt })}
                  onOpenVault={() => setVaultOpen(true)}
                  onOpenGuide={() => setActiveTab('help')}
                />
              )}

              {activeTab === 'help' && (
                <Suspense fallback={<div className="px-4 py-8 text-center text-xs text-key-muted">Loading Help Center…</div>}><HelpCenter onOpenProviders={() => setActiveTab('providers')} /></Suspense>
              )}

              {activeTab === 'memory' && (
                <MemoryContextWorkspace
                  memories={projectMemories}
                  activeProjectId={activeProjectId}
                  onAddMemory={async (entry) => {
                    try {
                      if (backendOnline && authUser && /^[0-9a-f-]{36}$/i.test(workspaceId) && /^[0-9a-f-]{36}$/i.test(activeProjectId)) {
                        const response = await fetch('/api/v1/workspace/memory', {
                          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            workspaceId, projectId: activeProjectId, title: entry.title,
                            summary: entry.summary, category: entry.category, source: entry.source
                          })
                        });
                        const data = await readProviderApiResponse(response);
                        setMemories((prev) => [data.memory, ...prev.filter((memory) => memory.id !== data.memory.id)]);
                      } else {
                        setMemories((prev) => [entry, ...prev]);
                      }
                      showToast('Saved context entry to project memory.', 'success');
                      return true;
                    } catch (error) {
                      showToast(error.message || 'Could not save project memory.', 'error');
                      return false;
                    }
                  }}
                  onUpdateMemory={async (id, entry) => {
                    try {
                      let savedMemory = { ...entry, id, projectId: activeProjectId, updatedAt: new Date().toISOString() };
                      if (backendOnline && authUser && /^[0-9a-f-]{36}$/i.test(workspaceId) && /^[0-9a-f-]{36}$/i.test(activeProjectId) && /^[0-9a-f-]{36}$/i.test(id)) {
                        const response = await fetch(`/api/v1/workspace/memory/${encodeURIComponent(id)}`, {
                          method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ workspaceId, projectId: activeProjectId, title: entry.title, summary: entry.summary, category: entry.category, source: entry.source })
                        });
                        const data = await readProviderApiResponse(response);
                        savedMemory = data.memory;
                      }
                      setMemories((previous) => previous.map((memory) => memory.id === id ? { ...memory, ...savedMemory } : memory));
                      showToast('Updated project context entry.', 'success');
                      return true;
                    } catch (error) {
                      showToast(error.message || 'Could not update project memory.', 'error');
                      return false;
                    }
                  }}
                  onDeleteMemory={async (id) => {
                    try {
                      if (backendOnline && authUser && /^[0-9a-f-]{36}$/i.test(workspaceId) && /^[0-9a-f-]{36}$/i.test(activeProjectId) && /^[0-9a-f-]{36}$/i.test(id)) {
                        const response = await fetch(`/api/v1/workspace/memory/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(workspaceId)}&projectId=${encodeURIComponent(activeProjectId)}`, {
                          method: 'DELETE', credentials: 'include'
                        });
                        await readProviderApiResponse(response);
                      }
                      setMemories((prev) => prev.filter((memory) => memory.id !== id));
                    } catch (error) {
                      showToast(error.message || 'Could not delete project memory.', 'error');
                    }
                  }}
                />
              )}

              {activeTab === 'history' && (
                <SessionsAndHistoryWorkspace
                  sessions={chatSessions}
                  runs={runs}
                  events={events}
                  projects={projects}
                  activeSessionId={activeSessionId}
                  onOpenSession={handleOpenSession}
                  onNewChat={handleNewChat}
                  onDeleteSession={handleDeleteSession}
                />
              )}

              {activeTab === 'usage' && <UsageCostWorkspace runs={projectRuns} workspaceId={workspaceId} />}

              {activeTab === 'skills-plugins' && <SkillsPluginsWorkspace />}

              {activeTab === 'observability' && (
                <SREObservabilityWorkspace
                  backendOnline={backendOnline}
                  authUser={authUser}
                  workspaceId={workspaceId}
                  providers={providers}
                  showToast={showToast}
                />
              )}

              {activeTab === 'projects' && (
                <ProjectsWorkspace
                  projects={projects}
                  activeProjectId={activeProjectId}
                  onSelectProject={(id) => {
                    setActiveProjectId(id);
                    setActiveTab('orchestrator');
                  }}
                  onCreateProject={async (proj) => {
                    try {
                      let savedProject = proj;
                      if (backendOnline && authUser && /^[0-9a-f-]{36}$/i.test(workspaceId)) {
                        const response = await fetch('/api/v1/workspace/projects', {
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ workspaceId, name: proj.name, description: proj.description })
                        });
                        const data = await readProviderApiResponse(response);
                        savedProject = {
                          id: data.project.id,
                          name: data.project.name,
                          description: data.project.description,
                          createdAt: data.project.createdAt,
                          updatedAt: data.project.updatedAt
                        };
                      }
                      setProjects((prev) => [savedProject, ...prev]);
                      setActiveProjectId(savedProject.id);
                      showToast(`Created project "${savedProject.name}".`, 'success');
                      return true;
                    } catch (error) {
                      showToast(error.message || 'Could not create project.', 'error');
                      return false;
                    }
                  }}
                  onUpdateProject={async (id, changes) => {
                    try {
                      const current = projects.find((project) => project.id === id);
                      if (!current) return;
                      let savedProject = { ...current, ...changes, updatedAt: new Date().toISOString() };
                      if (backendOnline && authUser && /^[0-9a-f-]{36}$/i.test(workspaceId) && /^[0-9a-f-]{36}$/i.test(id)) {
                        const response = await fetch(`/api/v1/workspace/projects/${encodeURIComponent(id)}`, {
                          method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ workspaceId, ...changes })
                        });
                        const data = await readProviderApiResponse(response);
                        savedProject = data.project;
                      }
                      setProjects((previous) => previous.map((project) => project.id === id ? { ...project, ...savedProject } : project));
                      showToast('Project details updated.', 'success');
                      return true;
                    } catch (error) {
                      showToast(error.message || 'Could not update project details.', 'error');
                      return false;
                    }
                  }}
                />
              )}

              {activeTab === 'legal' && (
                <LegalAndComplianceWorkspace authUser={authUser} showToast={showToast} />
              )}

              {activeTab === 'settings' && (
                <SettingsWorkspace
                  maxConcurrency={maxConcurrency}
                  setMaxConcurrency={setMaxConcurrency}
                  backendOnline={backendOnline}
                  authUser={authUser}
                  onAuthCleared={() => { setAuthUser(null); setRuns([]); }}
                  workspaceId={workspaceId}
                  onOpenVault={() => setVaultOpen(true)}
                  showToast={showToast}
                />
              )}
            </div>
          </main>
        )}
      </div>
      {inspectedTask && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/25" onClick={() => setInspectedTask(null)}>
        <aside ref={taskDialogRef} tabIndex={-1} className="key-task-inspector h-full w-full max-w-md bg-white border-l border-key-border shadow-xl flex flex-col" role="dialog" aria-modal="true" aria-label="Task details" onClick={(event) => event.stopPropagation()}>
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 shrink-0">
                {inspectedTask.id}
              </span>
              <h3 className="text-xs font-semibold text-slate-900 truncate">{inspectedTask.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setInspectedTask(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 shrink-0"
              aria-label="Close task details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <TaskStatusBadge status={inspectedTask.status} />
              <span className="text-slate-500">Agent: {inspectedTask.assignedAgentName}</span>
              {inspectedTask.modelId && <span className="font-mono text-slate-500">· {inspectedTask.modelId}</span>}
              {inspectedTask.fallbackUsed && <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-medium">Provider fallback used</span>}
            </div>

            {(inspectedTask.backendTaskId || inspectedTask.updatedAt) && (
              <div className="space-y-1 text-[11px] text-slate-500">
                {inspectedTask.backendTaskId && <div>Persisted task ID: <code className="break-all text-slate-700">{inspectedTask.backendTaskId}</code></div>}
                {inspectedTask.updatedAt && !Number.isNaN(new Date(inspectedTask.updatedAt).getTime()) && (
                  <div>Last updated <time dateTime={inspectedTask.updatedAt}>{new Date(inspectedTask.updatedAt).toLocaleString()}</time></div>
                )}
              </div>
            )}

            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase mb-1">Dependencies</div>
              {inspectedTask.dependencies?.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {inspectedTask.dependencies.map((dependency) => (
                    <li key={dependency} className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700">{dependency}</li>
                  ))}
                </ul>
              ) : <p className="text-slate-600">No task dependencies.</p>}
            </div>

            {inspectedTask.verificationNote && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px]">
                <strong>Verification Evidence:</strong> {inspectedTask.verificationNote}
              </div>
            )}

            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase mb-1">Task Objective</div>
              <p className="text-slate-700 leading-relaxed">{inspectedTask.description}</p>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase mb-1">Execution Output</div>
              {inspectedTask.output ? (
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <RichMarkdownRenderer content={inspectedTask.output} />
                </div>
              ) : (
                <p className="text-slate-400">No output generated yet.</p>
              )}
            </div>
          </div>
        </aside>
        </div>
      )}

      <ProviderVaultModal
        isOpen={vaultOpen}
        onClose={() => setVaultOpen(false)}
        providers={providers}
        setProviders={setProviders}
        showToast={showToast}
        sessionMetrics={sessionMetrics}
        workspaceId={workspaceId}
        authUser={authUser}
      />

      <AuthAccountModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        authUser={authUser}
        onAuthSuccess={setAuthUser}
        onOpenLegal={() => setActiveTab('legal')}
        showToast={showToast}
      />

      <CommandPaletteModal
        isOpen={cmdOpen}
        onClose={() => setCmdOpen(false)}
        navItems={navItems}
        onNavigate={setActiveTab}
        projects={projects}
        onSelectProject={setActiveProjectId}
        onOpenVault={() => setVaultOpen(true)}
        onNewChat={handleNewChat}
      />

      {/* Cookie & Storage Notice Banner */}
      {!cookieBannerDismissed && (
        <section className="key-cookie-notice fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-md z-40 rounded-xl bg-white border border-key-border p-4 text-key-ink shadow-lg text-xs space-y-3" role="region" aria-label="Privacy and storage notice">
          <h2 className="font-semibold text-sm">Privacy, Cookies & Local Storage Notice</h2>
          <p className="text-xs text-key-muted leading-relaxed">
            KEY OS uses strictly necessary session cookies and temporary server-side credential sessions with 24-hour sliding expiry; API keys are not stored in browser storage or PostgreSQL. Optional telemetry is disabled unless you opt in.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('legal');
                setCookieBannerDismissed(true);
                localStorage.setItem('key_cookie_notice_v1', 'acknowledged');
              }}
              className="min-h-10 px-3 py-2 rounded-control border border-key-border bg-white hover:bg-key-canvas text-key-ink text-xs font-medium"
            >
              Manage Preferences
            </button>
            <button
              type="button"
              onClick={() => {
                setCookieBannerDismissed(true);
                localStorage.setItem('key_cookie_notice_v1', 'acknowledged');
              }}
              className="min-h-10 px-3 py-2 rounded-control bg-key-primary hover:bg-key-ink text-white font-medium text-xs"
            >
              Acknowledge
            </button>
          </div>
        </section>
      )}


    </div>
  );
}

export default function App() {
  return (
    <KEYErrorBoundary>
      <KEYOSApp />
    </KEYErrorBoundary>
  );
}
