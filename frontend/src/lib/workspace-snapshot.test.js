import test from 'node:test';
import assert from 'node:assert/strict';
import { clearWorkspaceSnapshot, sanitizeProviderSnapshot } from './workspace-snapshot.js';

test('provider snapshots keep display metadata but drop all credential-like and unknown fields', () => {
  const snapshot = sanitizeProviderSnapshot([{
    id: 'provider-1',
    typeId: 'openai',
    name: 'OpenAI',
    status: 'connected',
    apiKey: 'must-not-persist',
    encryptedKey: 'must-not-persist',
    token: 'must-not-persist',
    secret: 'must-not-persist',
    credential: 'must-not-persist',
    refreshToken: 'must-not-persist',
    models: [{ apiKey: 'nested-secret' }],
    unknownCredentialField: 'must-not-persist'
  }]);
  assert.deepEqual(snapshot, [{
    id: 'provider-1',
    typeId: 'openai',
    name: 'OpenAI',
    status: 'connected'
  }]);
});

test('provider snapshot rejects malformed collection entries', () => {
  assert.deepEqual(sanitizeProviderSnapshot([null, [], 'bad', 1]), []);
});

test('workspace snapshot cleanup removes only workspace data and keeps theme and owner metadata', () => {
  const values = new Map([
    ['key_workspace_id', 'old-workspace'],
    ['key_projects_v1', '[]'],
    ['key_theme_v1', 'dark'],
    ['key_snapshot_owner_v1', 'user-1']
  ]);
  const storage = {
    removeItem(key) { values.delete(key); }
  };
  clearWorkspaceSnapshot(storage);
  assert.equal(values.has('key_workspace_id'), false);
  assert.equal(values.has('key_projects_v1'), false);
  assert.equal(values.get('key_theme_v1'), 'dark');
  assert.equal(values.get('key_snapshot_owner_v1'), 'user-1');
});
