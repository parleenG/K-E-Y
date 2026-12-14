import test from 'node:test';
import assert from 'node:assert/strict';
import { isBuildObjective } from '../src/components/max/max-intent.js';

test('MAX routes clear build requests to the Orchestrator', () => {
  const examples = [
    'Build me a website',
    'Create a task management app',
    'Can you build a landing page?',
    'Could you please make me a dashboard?',
    'I want to build a mobile app',
    'I want you to create an API',
    'I need you to implement authentication',
    'Help me develop a portfolio site',
    'Please generate a starter project'
  ];

  for (const example of examples) {
    assert.equal(isBuildObjective(example), true, example);
  }
});

test('MAX keeps informational questions in the conversational path', () => {
  const examples = [
    'How do I build a website?',
    'Explain how to create a React component',
    'What does the Orchestrator do?',
    'Can you explain how authentication works?',
    'I want to learn how to make a website',
    'What should I consider before developing an app?',
    '',
    null
  ];

  for (const example of examples) {
    assert.equal(isBuildObjective(example), false, String(example));
  }
});
