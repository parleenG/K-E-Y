import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

export class VaultConfigurationError extends Error {
  constructor(message='The provider vault is not configured.') {
    super(message);
    this.name='VaultConfigurationError';
    this.code='VAULT_NOT_CONFIGURED';
    this.status=503;
  }
}

function associatedData(context,keyVersion) {
  return Buffer.from(JSON.stringify({workspaceId:context?.workspaceId||'',connectionId:context?.connectionId||'',provider:context?.provider||'',keyVersion}),'utf8');
}

export function createEnvelopeCipher({masterKey,keyVersion='test-v1'}={}) {
  if(!Buffer.isBuffer(masterKey)||masterKey.length!==32) {
    throw new VaultConfigurationError('The provider vault master key must be exactly 32 bytes.');
  }
  if(typeof keyVersion!=='string'||!/^[a-zA-Z0-9._-]{1,40}$/.test(keyVersion)) {
    throw new TypeError('Invalid encryption key version.');
  }

  return {
    keyVersion,
    encrypt(plaintext,context={}) {
      if(typeof plaintext!=='string'||!plaintext.length||Buffer.byteLength(plaintext,'utf8')>8192) {
        throw new TypeError('Provider credential must be a non-empty string up to 8192 bytes.');
      }
      const dataKey=randomBytes(32);
      const dataNonce=randomBytes(12);
      const aad=associatedData(context,keyVersion);
      const dataCipher=createCipheriv('aes-256-gcm',dataKey,dataNonce);
      dataCipher.setAAD(aad);
      const ciphertext=Buffer.concat([dataCipher.update(plaintext,'utf8'),dataCipher.final(),dataCipher.getAuthTag()]);

      const wrapNonce=randomBytes(12);
      const wrapCipher=createCipheriv('aes-256-gcm',masterKey,wrapNonce);
      wrapCipher.setAAD(aad);
      const wrappedCiphertext=Buffer.concat([wrapCipher.update(dataKey),wrapCipher.final()]);
      const wrappedDataKey=Buffer.concat([wrapNonce,wrapCipher.getAuthTag(),wrappedCiphertext]);

      dataKey.fill(0);
      return {secretCiphertext:ciphertext,secretNonce:dataNonce,wrappedDataKey,encryptionKeyVersion:keyVersion};
    },
    decrypt(record,context={}) {
      if(record?.encryptionKeyVersion!==keyVersion) throw new VaultConfigurationError('Credential uses an unsupported encryption key version.');
      const wrapped=Buffer.from(record.wrappedDataKey||[]);
      if(wrapped.length!==60) throw new Error('Wrapped credential key is malformed.');
      const wrapNonce=wrapped.subarray(0,12);
      const wrapTag=wrapped.subarray(12,28);
      const wrappedCiphertext=wrapped.subarray(28);
      const aad=associatedData(context,keyVersion);
      const unwrap=createDecipheriv('aes-256-gcm',masterKey,wrapNonce);
      unwrap.setAAD(aad);
      unwrap.setAuthTag(wrapTag);
      const dataKey=Buffer.concat([unwrap.update(wrappedCiphertext),unwrap.final()]);
      if(dataKey.length!==32) throw new Error('Unwrapped credential key is invalid.');

      const ciphertext=Buffer.from(record.secretCiphertext||[]);
      if(ciphertext.length<16) throw new Error('Encrypted credential is malformed.');
      const dataNonce=Buffer.from(record.secretNonce||[]);
      if(dataNonce.length!==12) throw new Error('Credential nonce is malformed.');
      const tag=ciphertext.subarray(ciphertext.length-16);
      const body=ciphertext.subarray(0,ciphertext.length-16);
      const decipher=createDecipheriv('aes-256-gcm',dataKey,dataNonce);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      const plaintext=Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8');
      dataKey.fill(0);
      return plaintext;
    }
  };
}

let environmentVault;
export function getEnvironmentVault() {
  if(environmentVault) return environmentVault;
  const encoded=process.env.KEY_VAULT_MASTER_KEY;
  if(!encoded) throw new VaultConfigurationError('KEY_VAULT_MASTER_KEY is not configured.');
  const masterKey=Buffer.from(encoded,'base64url');
  if(masterKey.length!==32) throw new VaultConfigurationError('KEY_VAULT_MASTER_KEY must decode to exactly 32 bytes.');
  environmentVault=createEnvelopeCipher({masterKey,keyVersion:process.env.KEY_VAULT_KEY_VERSION||'env-v1'});
  return environmentVault;
}
