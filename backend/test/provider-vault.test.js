import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createEnvelopeCipher } from '../src/security/provider-vault.js';

test('envelope encryption round-trips a secret without storing plaintext',()=>{
  const key=randomBytes(32),vault=createEnvelopeCipher({masterKey:key,keyVersion:'unit-v1'});
  const secret='sk-test-provider-secret-do-not-store-plaintext';
  const context={workspaceId:'workspace-a',connectionId:'connection-a',provider:'openai'};
  const encrypted=vault.encrypt(secret,context);
  assert.equal(encrypted.secretNonce.length,12);
  assert.equal(encrypted.wrappedDataKey.length,60);
  assert.equal(encrypted.secretCiphertext.toString('utf8').includes(secret),false);
  assert.equal(vault.decrypt(encrypted,context),secret);
  assert.throws(()=>vault.decrypt(encrypted,{...context,workspaceId:'workspace-b'}));
});
test('tampering and key-version mismatches fail closed',()=>{
  const vault=createEnvelopeCipher({masterKey:randomBytes(32),keyVersion:'unit-v1'});
  const encrypted=vault.encrypt('another-private-api-key');
  const tampered={...encrypted,secretCiphertext:Buffer.from(encrypted.secretCiphertext)};
  tampered.secretCiphertext[0]^=1;
  assert.throws(()=>vault.decrypt(tampered));
  const wrongVersion={...encrypted,encryptionKeyVersion:'old-key'};
  assert.throws(()=>vault.decrypt(wrongVersion),/unsupported encryption key version/i);
});
test('vault rejects invalid master key sizes and oversized credentials',()=>{
  assert.throws(()=>createEnvelopeCipher({masterKey:Buffer.alloc(16)}));
  const vault=createEnvelopeCipher({masterKey:randomBytes(32)});
  assert.throws(()=>vault.encrypt('x'.repeat(8193)));
});
