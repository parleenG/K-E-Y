export function inferEmotion(text = '') {
  const value = String(text).toLowerCase();
  if (/(thanks|amazing|awesome|great|perfect|wonderful|congratulations|success)/.test(value)) return 'happy';
  if (/(sorry|sad|upset|frustrat|angry|stressed|worried|anxious|confus|overwhelm|problem|error|failed|stuck|help me)/.test(value)) return 'empathetic';
  if (/(why|how|what if|wonder|curious|explain|tell me more)/.test(value)) return 'curious';
  if (/(done|completed|shipped|published|achieved|solved)/.test(value)) return 'celebrating';
  return 'focused';
}

export function voiceStyle(emotion) {
  const styles = {
    happy: [1.08, 1.16],
    celebrating: [1.12, 1.2],
    curious: [1.02, 1.12],
    empathetic: [0.91, 0.96],
    concerned: [0.92, 0.94],
    focused: [0.98, 1.02],
    idle: [1, 1.04]
  };
  return styles[emotion] || styles.idle;
}

export function getPresenceLabel(state, busy = false) {
  if (busy || state === 'thinking') return 'Thinking through it';
  if (state === 'listening') return 'Listening';
  if (state === 'speaking' || state === 'explaining') return 'Speaking';
  if (state === 'concerned') return 'Here to help';
  if (state === 'celebrating') return 'Making progress';
  if (state === 'curious') return 'Curious';
  if (state === 'greeting') return 'Good to see you';
  return 'Ready to help';
}

export const starterPrompts = Object.freeze([
  'Show me around K.E.Y.',
  'Help me understand providers and models',
  'How do multi-agent builds work?',
  'Help me troubleshoot an issue'
]);

export const proFeatureDescriptions = Object.freeze([
  'Workspace-wide read-only investigations',
  'Daily, weekly and monthly token reports',
  'Efficiency recommendations and usage insights',
  'Provider and model limit monitoring',
  'Proactive alerts and guided navigation'
]);

const NAVIGATION_INTENTS = Object.freeze([
  { id: 'orchestrator', label: 'Orchestrator', aliases: ['orchestrator', 'build workspace', 'new build'] },
  { id: 'my-builds', label: 'My Builds', aliases: ['my builds', 'saved builds', 'build library'] },
  { id: 'tasks', label: 'Tasks & Topology', aliases: ['tasks', 'task history', 'topology', 'workflows'] },
  { id: 'agents', label: 'Agents', aliases: ['agents', 'specialists', 'workforce'] },
  { id: 'providers', label: 'Providers & Models', aliases: ['providers', 'providers and models', 'providers & models', 'models', 'integrations'] },
  { id: 'help', label: 'Help Center', aliases: ['help', 'help center', 'documentation', 'support'] },
  { id: 'memory', label: 'Shared Memory', aliases: ['memory', 'shared memory', 'project context'] },
  { id: 'history', label: 'Chat History', aliases: ['chat history', 'history', 'previous chats', 'sessions'] },
  { id: 'usage', label: 'Usage & Cost', aliases: ['usage', 'usage and cost', 'usage & cost', 'tokens', 'cost'] },
  { id: 'billing', label: 'Plans & Billing', aliases: ['billing', 'plans', 'plans and billing', 'subscription'] },
  { id: 'observability', label: 'SRE & Telemetry', aliases: ['observability', 'telemetry', 'system health', 'monitoring'] },
  { id: 'projects', label: 'Projects', aliases: ['projects', 'project workspace'] },
  { id: 'legal', label: 'Legal & Privacy', aliases: ['legal', 'privacy', 'legal and privacy', 'terms'] },
  { id: 'settings', label: 'Settings', aliases: ['settings', 'preferences', 'account settings'] }
]);

export function resolveNavigationIntent(text = '') {
  const value = String(text).trim().toLowerCase().replace(/[.!?]+$/, '');
  const match = value.match(/^(?:(?:please|can you|could you|would you)\s+)?(?:open|go to|take me to|navigate to|switch to|show me)\s+(?:the\s+)?(.+)$/i);
  if (!match) return null;
  const target = match[1].replace(/\s+(?:page|section|workspace)$/, '').trim();
  const route = NAVIGATION_INTENTS.find((item) => item.aliases.includes(target));
  return route ? { id: route.id, label: route.label } : null;
}

export function isBuildObjective(text = '') {
  const value = String(text || '').trim();
  if (!value) return false;
  const verbs = '(?:build|create|develop|implement|generate|make|execute|run)';
  return [
    new RegExp('^(?:(?:please|can you|could you|would you)\\s+)?' + verbs + '\\b', 'i'),
    new RegExp('^(?:could you|can you|would you)\\s+(?:please\\s+)?' + verbs + '\\b', 'i'),
    new RegExp('\\bi want (?:you\\s+)?to\\s+' + verbs + '\\b', 'i'),
    new RegExp('\\bi need you to\\s+' + verbs + '\\b', 'i'),
    new RegExp('^(?:can you|could you|would you)\\s+help (?:me|us)\\s+(?:to\\s+)?' + verbs + '\\b', 'i'),
    new RegExp('\\bhelp (?:me|us)\\s+(?:to\\s+)?' + verbs + '\\b', 'i')
  ].some((pattern) => pattern.test(value));
}
