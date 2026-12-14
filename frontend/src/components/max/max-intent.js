const BUILD_VERBS = '(?:build|create|develop|implement|generate|make|execute|run)';

export function isBuildObjective(value) {
  const objective = String(value || '').trim();
  if (!objective) return false;

  const patterns = [
    new RegExp('^' + BUILD_VERBS + '\\b', 'i'),
    new RegExp('^please\\s+' + BUILD_VERBS + '\\b', 'i'),
    new RegExp('\\b(?:could you|can you|would you)\\s+(?:please\\s+)?' + BUILD_VERBS + '\\b', 'i'),
    new RegExp('\\bi want\\s+(?:(?:you\\s+)?to\\s+)?' + BUILD_VERBS + '\\b', 'i'),
    new RegExp('\\bi need you to\\s+' + BUILD_VERBS + '\\b', 'i'),
    new RegExp('\\bhelp (?:me|us)\\s+(?:to\\s+)?' + BUILD_VERBS + '\\b', 'i')
  ];

  return patterns.some((pattern) => pattern.test(objective));
}
