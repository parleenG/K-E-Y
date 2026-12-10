import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const appUrl = new URL('../src/App.jsx', import.meta.url);

test('the shipped app uses KEY branding and does not reuse RavenX browser keys', async () => {
  const source = await readFile(appUrl, 'utf8');
  assert.match(source, /KEY/);
  assert.doesNotMatch(source, /RavenX|ravenx_/);
  assert.match(source, /key_vault_master_jwk_v1/);
  assert.match(source, /key_workspace_id/);
});
