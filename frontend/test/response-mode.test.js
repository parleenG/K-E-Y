import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldUseDirectResponse } from '../src/lib/response-mode.js';

test('everyday questions and conversation use one direct response', () => {
  for (const prompt of [
    'Hi KEY',
    'What is an API?',
    'Explain recursion in simple words.',
    'Why is the sky blue?',
    'Convert 10 km to miles.',
    'Thanks, that helped.',
    'Write a short email asking to reschedule a meeting.'
  ]) assert.equal(shouldUseDirectResponse(prompt), true, prompt);
});

test('complex engineering and multi-agent objectives use orchestration', () => {
  for (const prompt of [
    'Build a task management web app',
    'Implement authentication and workspace isolation',
    'Debug this production error',
    'Audit the backend for security issues',
    'Research this topic thoroughly',
    'Design a multi-tenant system architecture',
    'Create a comprehensive project roadmap',
    'Plan a step-by-step migration'
  ]) assert.equal(shouldUseDirectResponse(prompt, (value) => /\\b(build|create|make|develop|generate|code)\\b.*\\b(app|website|web|tool|ui)\\b/i.test(value)), false, prompt);
});

test('long prompts and explicit build intent never take the fast path', () => {
  assert.equal(shouldUseDirectResponse('x'.repeat(1201)), false);
  assert.equal(shouldUseDirectResponse('Make this into a calculator app', () => true), false);
});

test('attachments do not by themselves force multi-agent orchestration', () => {
  assert.equal(shouldUseDirectResponse('Summarize the attached note.'), true);
});
