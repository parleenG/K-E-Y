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
