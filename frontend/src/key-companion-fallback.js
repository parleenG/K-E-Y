const HELP = [
  {
    match: /\\b(what is k\\.?e\\.?y\\.?|what does k\\.?e\\.?y\\.? do|how does k\\.?e\\.?y\\.? work|orchestrator)\\b/,
    reply: 'K.E.Y. is an AI multi-agent orchestration workspace. You connect your own AI provider accounts, then give the Orchestrator a goal. It plans the work, assigns suitable agents and models, coordinates tasks, supervises execution, verifies results and brings the deliverable together.'
  },
  {
    match: /\\b(byok|provider connection|connect.*provider|api key|provider account)\\b/,
    reply: 'K.E.Y. uses bring-your-own-provider access. Connect an account you control in Providers & Models; available models from that connected account can then be used by the Orchestrator. K.E.Y. does not need you to paste provider secrets into MAX chat.'
  },
  {
    match: /\\b(what is max|who are you|max companion|max pro|max free)\\b/,
    reply: 'I am MAX, K.E.Y.’s built-in companion. I can guide you around the workspace and run the read-only reports available to your account. MAX is separate from the Orchestrator and does not execute builds or change workspace data.'
  },
  {
    match: /\\b(watchtower|monitoring|background monitor|alerts)\\b/,
    reply: 'MAX Watchtower reviews recorded workspace metadata and provider signals. Background monitoring is an optional MAX Pro feature; when enabled, it scans on a scheduled cycle. In-app alerts can be muted separately, and marking a report reviewed applies only to that exact report.'
  },
  {
    match: /\\b(workspace analysis|analy[sz]e my workspace|workspace report|bottleneck)\\b/,
    reply: 'MAX Workspace Analysis summarizes the available indexed metadata and usage records. It can highlight recent failures, repeated task attempts, stale work and incomplete pricing coverage. It is evidence-based and does not claim a root cause when the records do not establish one.'
  },
  {
    match: /\\b(shared memory|workspace context|project context)\\b/,
    reply: 'Shared Memory stores project context for the Orchestrator and its agents. MAX Pro can also use a bounded workspace metadata snapshot in conversations when you explicitly enable Workspace context in MAX settings. Prompts, chat contents, credentials and generated source are excluded from that snapshot.'
  },
  {
    match: /\\b(privacy|what data|my prompts|chat contents|credentials)\\b/,
    reply: 'MAX workspace indexing and monitoring use allowlisted metadata, not task prompts, task instructions, chat contents, provider credentials or generated source. Workspace-aware MAX Pro chat is opt-in and uses a bounded metadata snapshot. General managed MAX inference still requires the platform service to be configured.'
  },
  {
    match: /\\b(what can you do|help|features|how can you help)\\b/,
    reply: 'I can guide you to K.E.Y. pages, explain provider connections and orchestration, and help you run available usage, workspace and monitoring reports. I do not execute builds, retry tasks, connect providers or change workspace settings on your behalf.'
  }
];

export function getOfflineMaxReply(query) {
  const text = String(query || '').trim().toLowerCase();
  if (!text) return null;
  const entry = HELP.find((item) => item.match.test(text));
  return entry?.reply || null;
}
