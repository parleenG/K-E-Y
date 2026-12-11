import test from 'node:test';
import assert from 'node:assert/strict';
import { createDictationSession, speakText, stopSpeaking, supportsDictation, supportsSpeechOutput } from '../src/lib/voice.js';

test('voice features degrade safely when browser speech APIs are unavailable', () => {
  assert.equal(createDictationSession(), null);
  assert.equal(speakText('hello'), false);
  assert.equal(supportsDictation(), false);
  assert.equal(supportsSpeechOutput(), false);
  assert.doesNotThrow(() => stopSpeaking());
});
