import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/max/MaxAssistantDock.jsx', import.meta.url), 'utf8');

test('MAX sends general conversation to its authenticated managed chat endpoint', () => {
  assert.match(source, /fetch\('\/api\/v1\/max\/chat'/);
  assert.match(source, /credentials: 'include'/);
  assert.match(source, /role: message\.role === 'user' \? 'user' : 'assistant'/);
  assert.match(source, /MAX is thinking/);
});

test('MAX keeps build execution with the Orchestrator and does not send provider credentials', () => {
  assert.match(source, /onSubmitObjective\(\{ objective, attachments: \[\], buildId: null \}\)/);
  assert.match(source, /isBuildObjective/);
  assert.doesNotMatch(source, /providerKey|apiKey|x-byok-key/i);
});

test('MAX reports unavailable managed inference honestly', () => {
  assert.match(source, /MAX_INFERENCE_NOT_CONFIGURED/);
  assert.match(source, /independent reasoning service is not connected yet/);
});


test('MAX loads its 3D character only after opening the assistant', () => {
  assert.match(source, /lazy\(\(\) => import\('\.\/Max3DCharacter\.jsx'\)/);
  assert.match(source, /<Suspense fallback={<MaxCharacterFallback/);
  assert.doesNotMatch(source, /<Max3DCharacter size={78}/);
});
