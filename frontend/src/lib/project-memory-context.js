const STOP_WORDS = new Set([
  'about','after','again','against','also','and','any','are','because','been','before','being',
  'between','both','could','does','doing','down','during','each','few','for','from','further',
  'have','having','here','how','into','just','more','most','not','only','other','our','out',
  'over','same','should','some','such','than','that','the','their','them','then','there',
  'these','they','this','those','through','under','until','very','was','were','what','when',
  'where','which','while','with','would','your'
]);
function tokens(value) {
  return new Set(String(value || '').toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,}/g)?.filter((word) => !STOP_WORDS.has(word)) || []);
}
function overlapCount(left, right) {
  let count = 0;
  for (const word of left) if (right.has(word)) count += 1;
  return count;
}
function recencyScore(value) {
  const time = Date.parse(value || '');
  if (!Number.isFinite(time)) return 0;
  const ageDays = Math.max(0, (Date.now() - time) / 86400000);
  return Math.max(0, 0.5 - ageDays / 60);
}
/**
 * Selects a compact, task-relevant memory package.
 * estimatedTokens is a character-based estimate, not provider-reported usage.
 */
export function selectRelevantProjectMemories(memories, {
  objective = '',
  taskTitle = '',
  taskInstructions = '',
  projectDescription = '',
  maxItems = 4,
  maxChars = 4200
} = {}) {
  const candidates = Array.isArray(memories) ? memories : [];
  const queryTokens = tokens([objective, taskTitle, taskInstructions, projectDescription].join(' '));
  const unique = new Map();
  for (const memory of candidates) {
    const title = String(memory?.title || '').trim().slice(0, 160);
    const summary = String(memory?.summary || '').trim();
    if (!title || !summary) continue;
    const fingerprint = summary.toLowerCase().replace(/\s+/g, ' ').slice(0, 500);
    if (unique.has(fingerprint)) continue;
    const titleOverlap = overlapCount(tokens(title), queryTokens);
    const summaryOverlap = overlapCount(tokens(summary), queryTokens);
    const score = titleOverlap * 4 + summaryOverlap + recencyScore(memory.updatedAt || memory.createdAt);
    unique.set(fingerprint, {
      id: String(memory.id || ''),
      category: memory.category === 'decision' ? 'decision' : 'discovery',
      title, summary,
      source: String(memory.source || 'Project memory').slice(0, 120),
      score, createdAt: memory.createdAt || null
    });
  }
  const ranked = [...unique.values()].sort((a, b) => b.score - a.score);
  const hasRelevantMatch = ranked.some((item) => item.score >= 1);
  const selected = [];
  let characterCount = 0;
  const rankedCandidates = hasRelevantMatch ? ranked.filter((item) => item.score >= 1) : ranked;
  for (const item of rankedCandidates) {
    if (selected.length >= Math.max(1, Math.min(8, maxItems))) break;
    const remaining = maxChars - characterCount;
    if (remaining <= 120) break;
    const title = item.title.slice(0, Math.min(160, remaining));
    const source = item.source.slice(0, 120);
    const summaryBudget = Math.max(0, Math.min(1400, remaining - title.length - source.length - 24));
    const summary = item.summary.slice(0, summaryBudget);
    if (!summary) continue;
    const compact = { id: item.id, category: item.category, title, summary, source, createdAt: item.createdAt };
    const size = title.length + summary.length + source.length + 24;
    if (characterCount + size > maxChars) continue;
    selected.push(compact);
    characterCount += size;
  }
  if (!hasRelevantMatch && selected.length > 1) {
    selected.splice(1);
    characterCount = selected[0].title.length + selected[0].summary.length + selected[0].source.length + 24;
  }
  return {
    items: selected,
    selectionStrategy: hasRelevantMatch ? 'keyword_relevance' : 'recent_fallback',
    selectedCount: selected.length,
    characterCount,
    estimatedTokens: Math.ceil(characterCount / 4)
  };
}
