export function shouldUseDirectResponse(objective, isBuildIntent = () => false) {
  const text = String(objective || '').trim();
  if (!text || isBuildIntent(text)) return false;
  if (text.length > 1200) return false;

  const explicitWork = /\b(build|develop|implement|deploy|refactor|debug|troubleshoot|fix the (?:bug|issue|code)|audit|investigate|research (?:in depth|thoroughly|comprehensively)|architect|system design|design an? (?:system|platform|architecture)|migrate|integrate|automate|orchestrate|multi[- ]agent|multiple agents|step[- ]by[- ]step plan|project roadmap|comprehensive report|detailed technical report|full implementation|migration|design .*\\b(architecture|system|platform)\\b|step[- ]by[- ]step)\b/i;
  if (explicitWork.test(text)) return false;

  const asksForDeepWork = /\b(in[- ]depth|deep dive|comprehensive|end[- ]to[- ]end|production[- ]ready|full[- ]scale|multiple deliverables|compare in detail|analy[sz]e (?:the entire|all of|this whole)|review (?:the entire|all of|this whole))\b/i;
  if (asksForDeepWork.test(text)) return false;

  // Default to one direct model call for everyday questions and conversation.
  // Attachments alone do not require a multi-agent plan.
  return true;
}
