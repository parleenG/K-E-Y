import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const start = app.indexOf('function shouldUseDirectResponse');
const end = app.indexOf('const ModelRouter', start);
const source = app.slice(start, end);
const classifier = new Function(source.replace('function shouldUseDirectResponse', 'return function shouldUseDirectResponse') + ';')();

test('simple questions and everyday conversation use direct response', () => {
  for (const prompt of [
    'What is an API?',
    'Explain photosynthesis simply.',
    'Hey, how are you?',
    'Thanks!',
    'What is 12 times 8?',
    'Rewrite this sentence more clearly.'
  ]) assert.equal(classifier(prompt), true, prompt);
});

test('builds and substantial engineering or research requests use orchestration', () => {
  for (const prompt of [
    'Build a task management web app.',
    'Implement authentication in my app.',
    'Debug this production error and identify the root cause.',
    'Research this topic in depth.',
    'Design a system architecture for a global SaaS platform.',
    'Create a comprehensive project roadmap.'
  ]) assert.equal(classifier(prompt), false, prompt);
});

test('empty and long requests are not classified as quick chat', () => {
  assert.equal(classifier(''), false);
  assert.equal(classifier('Explain this: ' + 'detail '.repeat(200)), false);
});

test('direct path calls one provider completion before planner/task creation', () => {
  const handler = app.slice(app.indexOf('const handleSubmitObjective'), app.indexOf('const handleCancelRun'));
  const direct = handler.indexOf('if (directResponse)');
  const planner = handler.indexOf('const plannerAgent');
  assert.ok(direct >= 0 && planner > direct);
  const directBranch = handler.slice(direct, planner);
  assert.match(directBranch, /ProviderAdapter\.generateCompletion/);
  assert.match(directBranch, /tasks: \[\]/);
  assert.doesNotMatch(directBranch, /createBackendRun|/);
});
