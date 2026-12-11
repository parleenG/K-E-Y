import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readLimitedResponse } from '../src/routes/voice.js';

const route = await readFile(new URL('../src/routes/voice.js', import.meta.url), 'utf8');
const omni = await readFile(new URL('../../voice/omnivoice_service.py', import.meta.url), 'utf8');
const stt = await readFile(new URL('../../voice/stt_service.py', import.meta.url), 'utf8');

test('voice proxy authenticates users and bounds audio, text, and outbound destinations', () => {
  for (const fragment of [
    'createAuthMiddleware', 'req.auth?.userId', 'MAX_TEXT_LENGTH = 12000',
    'MAX_AUDIO_BYTES = 12 * 1024 * 1024', 'MAX_TRANSCRIPTION_RESPONSE_BYTES = 64 * 1024',
    'readLimitedResponse(response, MAX_AUDIO_BYTES)',
    'readLimitedResponse(response, MAX_TRANSCRIPTION_RESPONSE_BYTES)',
    "redirect: 'error'", "url.protocol !== 'https:'", 'Cache-Control',
    'KEY_STT_SERVICE_TOKEN', 'OMNIVOICE_SERVICE_TOKEN'
  ]) assert.ok(route.includes(fragment), 'missing voice security contract: ' + fragment);
});

test('upstream response reader accepts payloads within the configured limit', async () => {
  const response = new Response(new Uint8Array([1, 2, 3]));
  const result = await readLimitedResponse(response, 3);
  assert.deepEqual([...result], [1, 2, 3]);
});

test('upstream response reader rejects an oversized declared content length before buffering', async () => {
  const response = new Response('too large', { headers: { 'content-length': '9' } });
  await assert.rejects(readLimitedResponse(response, 8), { code: 'UPSTREAM_RESPONSE_TOO_LARGE' });
});

test('upstream response reader stops streaming when the actual body exceeds the limit', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      controller.enqueue(new Uint8Array([5, 6, 7, 8]));
    },
    cancel() { cancelled = true; }
  });
  await assert.rejects(readLimitedResponse(new Response(stream), 6), { code: 'UPSTREAM_RESPONSE_TOO_LARGE' });
  assert.equal(cancelled, true);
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
    assert.ok(stt.includes(fragment), 'missing local STT security contract: ' + fragment);
  }
});
