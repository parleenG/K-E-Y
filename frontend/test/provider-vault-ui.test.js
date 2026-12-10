import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
test('provider UI stores credentials through the authenticated server vault',()=>{
  assert.match(source,/\/api\/v1\/providers/);
  assert.match(source,/Save to Workspace Vault/);
  assert.match(source,/Stored securely on server/);
  assert.match(source,/\/api\/v1\/providers\/\$\{encodeURIComponent\(provider.serverConnectionId\)\}\/chat/);
  assert.match(source,/\/api\/v1\/providers\/\$\{encodeURIComponent\(provider.serverConnectionId\)\}\/validate/);
  assert.doesNotMatch(source,/AES-GCM-256 local encryption/);
  assert.doesNotMatch(source,/VaultCrypto/);
  assert.doesNotMatch(source,/x-byok-key/);
});
test('provider UI validates credentials before marking them connected',()=>{
  assert.match(source,/ProviderAdapter\.testConnection/);
  assert.match(source,/validated and activated/);
  assert.match(source,/Credential saved securely, but validation failed/);
});
