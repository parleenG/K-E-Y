export function shouldUseDirectResponse(objective, isBuildIntent = () => false) {
  const text = String(objective || '').trim();
  if (!text || isBuildIntent(text)) return false;
  if (text.length > 5000) return false;

  // Reserve orchestration for work that benefits from planning or evidence gathering.
  const explicitWork = /\b(implement|deploy|refactor|debug|troubleshoot|fix the (?:bug|issue|code)|audit|investigate|research|architect|system design|design an? (?:system|platform|architecture)|migrate|integrate|automate|orchestrate|multi[- ]agent|multiple agents|step[- ]by[- ]step plan|project roadmap|comprehensive report|detailed technical report|full implementation|migration|design.*(architecture|system|platform)|step[- ]by[- ]step)\b/i;
  if (explicitWork.test(text)) return false;

  const asksForDeepWork = /\b(in[- ]depth|deep dive|thoroughly|comprehensively|comprehensive|end[- ]to[- ]end|production[- ]ready|full[- ]scale|multiple deliverables|compare in detail|analy[sz]e (?:the entire|all of|this whole)|review (?:the entire|all of|this whole))\b/i;
  if (asksForDeepWork.test(text)) return false;

  // Everyday questions and conversation use one direct model call.
  // Attachments alone do not require a multi-agent plan.
  return true;
}
