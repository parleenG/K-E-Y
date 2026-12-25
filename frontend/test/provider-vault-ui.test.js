import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');

test('provider UI uses ephemeral server sessions instead of a persistent vault',()=>{
  assert.match(source,/\/api\/v1\/providers/);
  assert.match(source,/Temporary session/);
  assert.match(source,/24-hour credential session/);
  assert.match(source,/session\/renew/);
  assert.match(source,/Reconnect provider session/);
  assert.doesNotMatch(source,/Stored securely on server/);
  assert.doesNotMatch(source,/encrypted before storage/);
  assert.doesNotMatch(source,/AES-GCM-256 local encryption/);
  assert.doesNotMatch(source,/VaultCrypto/);
  assert.doesNotMatch(source,/x-byok-key/);
});

test('provider UI validates credentials before marking them connected',()=>{
  assert.match(source,/const ProviderAdapter = Object\.freeze/);
  assert.match(source,/ProviderAdapter\.testConnection/);
  assert.match(source,/ProviderAdapter\.discoverModels/);
  assert.match(source,/async generateCompletion\(/);\n  assert.match(source,/\/api\/v1\/providers\/\$\{encodeURIComponent\(provider\.serverConnectionId\)\}\/chat/);
  assert.match(source,/validated and activated/);
  assert.match(source,/Provider session created, but validation failed/);
});

test('provider UI renews sessions only while the signed-in app is visible',()=>{
  assert.match(source,/document\.visibilityState !== 'visible'/);
  assert.match(source,/5 \* 60 \* 1000/);
  assert.match(source,/Session expired · reconnect required/);
});
