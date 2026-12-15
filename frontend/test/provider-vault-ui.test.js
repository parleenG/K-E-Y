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
  assert.match(source,/ProviderAdapter\.generateCompletion/);
  assert.match(source,/validated and activated/);
  assert.match(source,/Provider session created, but validation failed/);
});

test('provider UI renews sessions only while the signed-in app is visible',()=>{
  assert.match(source,/document\.visibilityState !== 'visible'/);
  assert.match(source,/5 \* 60 \* 1000/);
  assert.match(source,/Session expired · reconnect required/);
});

test('model controls distinguish local preferences from verified provider connections',()=>{
  assert.match(source,/Availability preferences are stored in this browser and used for agent assignments/);
  assert.match(source,/Suggested · connect to configure/);
  assert.match(source,/Connect and verify this provider before changing model availability/);
  assert.match(source,/Connect and verify this provider before adding a model ID/);
  assert.match(source,/this browser's .* model preferences/);
  assert.doesNotMatch(source,/Server catalogue/);
  assert.doesNotMatch(source,/routing pool/);
});

test('cloud provider badges never claim a connection without a server credential session',()=>{
  assert.match(source,/const DEFAULT_PROVIDERS = \[\];/);
  assert.match(source,/supportsZeroKeyRuntime: false/);
  assert.match(source,/Connect with your own Google AI API key/);
  assert.match(source,/function normalizeStoredProviders/);
  assert.match(source,/enabled: false,[\s\S]*?status: 'needs_reconnect'/);
  assert.match(source,/Checking server credential session/);
  assert.match(source,/credentialExpiresAt: null/);
  assert.match(source,/const SERVER_MANAGED_PROVIDER_IDS = new Set/);
  assert.match(source,/function reconcileServerProviders/);
  assert.match(source,/mapServerProvider\(connection, existing\)/);
  assert.match(source,/!SERVER_MANAGED_PROVIDER_IDS\.has\(provider\.typeId\)/);
  assert.doesNotMatch(source,/Runtime \/ BYOK Ready/);
  assert.match(source,/if \(!isOpen\) setKeyInput\(''\)/);
  assert.match(source,/setKeyInput\(''\);\s*showToast\(err\.message \|\| 'Unable to store provider credential\.'/);
});

test('server provider list is authoritative and clears stale cloud connection badges',()=>{
  assert.match(source,/setProviders\(\(previous\) => reconcileServerProviders\(previous, data\.connections\)\)/);
  assert.match(source,/setProviders\(\(previous\) => reconcileServerProviders\(previous, providerData\.connections\)\)/);
});
