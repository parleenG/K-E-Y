import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getOrchestrationAttachmentError,
  growComposerTextarea,
  MAX_ORCHESTRATION_FILE_BYTES
} from '../src/lib/orchestration-attachments.js';

test('orchestration attachments accept bounded text formats and reject unsupported documents', () => {
  assert.equal(getOrchestrationAttachmentError({ name: 'requirements.md', size: 1024, type: 'text/markdown' }), null);
  assert.match(getOrchestrationAttachmentError({ name: 'brief.pdf', size: 1024, type: 'application/pdf' }), /text files only/);
  assert.match(getOrchestrationAttachmentError({ name: 'oversized.txt', size: MAX_ORCHESTRATION_FILE_BYTES + 1, type: 'text/plain' }), /256 KB or smaller/);
});

test('composer text area grows with content and caps its height with internal scrolling', () => {
  const element = { scrollHeight: 300, style: {} };
  growComposerTextarea(element, 240);
  assert.equal(element.style.height, '240px');
  assert.equal(element.style.overflowY, 'auto');

  element.scrollHeight = 80;
  growComposerTextarea(element, 240);
  assert.equal(element.style.height, '80px');
  assert.equal(element.style.overflowY, 'hidden');
});

test('composer sizing safely ignores a missing DOM element', () => {
  assert.doesNotThrow(() => growComposerTextarea(null));
});
