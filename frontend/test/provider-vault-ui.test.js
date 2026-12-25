import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');

test('provider UI uses persistent encrypted BYOK connections without expiring sessions',()=>{
  assert.match(source,/\/api\/v1\/providers/);
  assert.match(source,/Saved securely/);
  assert.match(source,/hasApiKey/);
  assert.match(source,/Provider vault/);
  assert.doesNotMatch(source,/Temporary session/);
  assert.doesNotMatch(source,/24-hour credential session/);
  assert.doesNotMatch(source,/session\/renew/);
  assert.doesNotMatch(source,/credentialExpiresAt/);
  assert.doesNotMatch(source,/VaultCrypto/);
  assert.doesNotMatch(source,/x-byok-key/);
});

test('provider UI validates credentials before marking them connected',()=>{
  assert.match(source,/const ProviderAdapter = Object\.freeze/);
  assert.match(source,/ProviderAdapter\.testConnection/);
  assert.match(source,/ProviderAdapter\.discoverModels/);
  assert.match(source,/async generateCompletion\(/);
  assert.match(source,/\/api\/v1\/providers\/\$\{encodeURIComponent\(provider\.serverConnectionId\)\}\/chat/);
  assert.match(source,/validated and activated/);
  assert.match(source,/Provider connection saved, but validation failed/);
});

test('provider UI no longer runs a credential-session renewal loop',()=>{
  assert.doesNotMatch(source,/document\.visibilityState !== 'visible'/);
  assert.doesNotMatch(source,/5 \* 60 \* 1000/);
  assert.doesNotMatch(source,/Session expired · reconnect required/);
  assert.doesNotMatch(source,/session\/renew/);
  assert.match(source,/Saved securely/);
});


test('provider marks are bundled locally and the workspace canvas is pure white',()=>{
  assert.match(source,/openai: \['openai\.svg', 'OpenAI'\]/);
  assert.match(source,/groq: \['groq\.svg', 'Groq'\]/);
  assert.doesNotMatch(source,/cdn\.simpleicons\.org/);
  assert.match(source,/key-app--workspace[^\n]*bg-white/);
});
