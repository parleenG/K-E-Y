import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shouldUseDirectResponse } from '../src/lib/response-mode.js';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('simple questions and everyday conversation use direct response', () => {
  for (const prompt of [
    'What is an API?',
    'Explain photosynthesis simply.',
    'Hey, how are you?',
    'Thanks!',
    'What is 12 times 8?',
    'Rewrite this sentence more clearly.'
  ]) assert.equal(shouldUseDirectResponse(prompt), true, prompt);
});

test('builds and substantial engineering or research requests use orchestration', () => {
  const isBuildIntent = (text) => /\\b(build|create|make|develop|generate)\\b.*\\b(app|application|website|tool|dashboard|game)\\b/i.test(text);
  for (const prompt of [
    'Build a task management web app.',
    'Implement authentication in my app.',
    'Debug this production error and identify the root cause.',
    'Research this topic in depth.',
    'Research this topic thoroughly.',
    'Design a system architecture for a global SaaS platform.',
    'Create a comprehensive project roadmap.'
  ]) assert.equal(shouldUseDirectResponse(prompt, isBuildIntent), false, prompt);
});

test('empty and long requests are not classified as quick chat', () => {
  assert.equal(shouldUseDirectResponse(''), false);
  assert.equal(shouldUseDirectResponse('Explain this: ' + 'detail '.repeat(800)), false);
});

test('direct path performs one model completion before planner and task creation', () => {
  const start = app.indexOf('const handleSubmitObjective');
  const direct = app.indexOf('if (directResponse)', start);
  const planner = app.indexOf('const plannerAgent', direct);
  assert.ok(start >= 0 && direct > start && planner > direct);
  const directBranch = app.slice(direct, planner);
  assert.match(directBranch, /ProviderAdapter\\.generateCompletion/);
  assert.match(directBranch, /tasks: \\[\\]/);
  assert.doesNotMatch(directBranch, /createBackendRun|plannerAgent|taskPlan|createTask/);
});
