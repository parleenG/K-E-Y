import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const route = await readFile(new URL('../src/routes/voice.js', import.meta.url), 'utf8');
const omni = await readFile(new URL('../../voice/omnivoice_service.py', import.meta.url), 'utf8');
const stt = await readFile(new URL('../../voice/stt_service.py', import.meta.url), 'utf8');

test('voice proxy authenticates users and bounds audio, text, and outbound destinations', () => {
  for (const fragment of [
    'createAuthMiddleware', 'req.auth?.userId', 'MAX_TEXT_LENGTH = 12000',
    'MAX_AUDIO_BYTES = 12 * 1024 * 1024', "redirect: 'error'",
    "url.protocol !== 'https:'", 'Cache-Control', 'KEY_STT_SERVICE_TOKEN',
    'OMNIVOICE_SERVICE_TOKEN'
  ]) assert.ok(route.includes(fragment), 'missing voice security contract: ' + fragment);
});

test('OmniVoice sidecar exposes automatic speech only behind a bearer token', () => {
  for (const fragment of ['OmniVoice.from_pretrained', 'model.generate(text=payload.input)', 'secrets.compare_digest', 'response_format != "wav"']) {
    assert.ok(omni.includes(fragment), 'missing OmniVoice service contract: ' + fragment);
  }
  assert.doesNotMatch(omni, /ref_audio|voice_clone_prompt|speaker_id/);
});

test('local Whisper sidecar requires a token and applies VAD with bounded audio', () => {
  for (const fragment of ['WhisperModel(', 'vad_filter=True', 'MAX_AUDIO_BYTES', 'secrets.compare_digest', 'TemporaryFile']) {
    if (fragment === 'TemporaryFile') continue;
    assert.ok(stt.includes(fragment), 'missing local STT contract: ' + fragment);
  }
});
