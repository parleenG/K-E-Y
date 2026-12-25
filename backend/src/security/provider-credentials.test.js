import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptProviderSecret, decryptProviderSecret } from './provider-credentials.js';

const ENV_KEY='KEY_BYOK_ENCRYPTION_KEY';
const VALID_KEY=Buffer.alloc(32,7).toString('base64url');

test('encrypts and decrypts provider keys without exposing plaintext',()=>{
  const previous=process.env[ENV_KEY];
  process.env[ENV_KEY]=VALID_KEY;
  try {
    const secret='sk-test-provider-secret-not-for-production';
    const encrypted=encryptProviderSecret(secret);
    assert.equal(decryptProviderSecret(encrypted),secret);
    assert.notEqual(encrypted.secret_ciphertext,secret);
    assert.equal(encrypted.encryption_key_version,1);
    assert.equal(Buffer.from(encrypted.secret_nonce,'base64url').length,12);
    assert.equal(Buffer.from(encrypted.secret_tag,'base64url').length,16);
  } finally {
    if(previous===undefined) delete process.env[ENV_KEY]; else process.env[ENV_KEY]=previous;
  }
});

test('fails closed when the encryption key is missing or invalid',()=>{
  const previous=process.env[ENV_KEY];
  try {
    delete process.env[ENV_KEY];
    assert.throws(()=>encryptProviderSecret('sk-test'),{code:'BYOK_ENCRYPTION_NOT_CONFIGURED'});
    process.env[ENV_KEY]='not-a-32-byte-key';
    assert.throws(()=>encryptProviderSecret('sk-test'),{code:'BYOK_ENCRYPTION_KEY_INVALID'});
  } finally {
    if(previous===undefined) delete process.env[ENV_KEY]; else process.env[ENV_KEY]=previous;
  }
});

test('rejects tampered ciphertext or authentication tags',()=>{
  const previous=process.env[ENV_KEY];
  process.env[ENV_KEY]=VALID_KEY;
  try {
    const encrypted=encryptProviderSecret('sk-test-provider-secret');
    const tampered={...encrypted,secret_tag:Buffer.alloc(16,1).toString('base64url')};
    assert.throws(()=>decryptProviderSecret(tampered),{code:'PROVIDER_CREDENTIAL_DECRYPTION_FAILED'});
  } finally {
    if(previous===undefined) delete process.env[ENV_KEY]; else process.env[ENV_KEY]=previous;
  }
});
