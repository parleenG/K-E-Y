import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPresenceLabel,
  inferEmotion,
  isBuildObjective,
  resolveNavigationIntent,
  proFeatureDescriptions,
  starterPrompts,
  voiceStyle
} from './max-companion-utils.js';

test('MAX emotion inference handles common conversational signals', () => {
  assert.equal(inferEmotion('That is amazing, thanks!'), 'happy');
  assert.equal(inferEmotion('I am stuck and frustrated'), 'empathetic');
  assert.equal(inferEmotion('Can you explain how this works?'), 'curious');
  assert.equal(inferEmotion('The build is completed'), 'celebrating');
  assert.equal(inferEmotion('Please review this configuration'), 'focused');
});

test('emotion inference safely handles empty and non-string input', () => {
  assert.equal(inferEmotion(), 'focused');
  assert.equal(inferEmotion(null), 'focused');
  assert.equal(inferEmotion(42), 'focused');
});

test('voice styles are stable and unknown moods use the neutral fallback', () => {
  assert.deepEqual(voiceStyle('empathetic'), [0.91, 0.96]);
  assert.deepEqual(voiceStyle('celebrating'), [1.12, 1.2]);
  assert.deepEqual(voiceStyle('unmapped'), [1, 1.04]);
});

test('presence labels describe the actual interaction state', () => {
  assert.equal(getPresenceLabel('idle'), 'Ready to help');
  assert.equal(getPresenceLabel('listening'), 'Listening');
  assert.equal(getPresenceLabel('speaking'), 'Speaking');
  assert.equal(getPresenceLabel('idle', true), 'Thinking through it');
});

test('quick-start and Pro descriptions remain presentational and bounded', () => {
  assert.equal(starterPrompts.length, 4);
  assert.equal(proFeatureDescriptions.length, 5);
  assert.ok(starterPrompts.every((prompt) => prompt.length <= 80));
});


test('MAX resolves explicit navigation requests to real K.E.Y. workspace tabs', () => {
  assert.deepEqual(resolveNavigationIntent('Open Providers & Models'), { id: 'providers', label: 'Providers & Models' });
  assert.deepEqual(resolveNavigationIntent('Take me to My Builds'), { id: 'my-builds', label: 'My Builds' });
  assert.deepEqual(resolveNavigationIntent('Please show me the settings page'), { id: 'settings', label: 'Settings' });
  assert.equal(resolveNavigationIntent('Show me around K.E.Y.'), null);
  assert.equal(resolveNavigationIntent('How do providers work?'), null);
});

test('MAX distinguishes build requests from informational questions', () => {
  for (const prompt of ['Build me a website', 'Can you create an API?', 'I want you to implement authentication', 'Help me develop a portfolio']) {
    assert.equal(isBuildObjective(prompt), true, prompt);
  }
  for (const prompt of ['How do I build a website?', 'Explain how to create a React component', 'What does the Orchestrator do?', '']) {
    assert.equal(isBuildObjective(prompt), false, prompt);
  }
});
