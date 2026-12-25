import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
function masterKey() {
  const encoded = process.env.KEY_BYOK_ENCRYPTION_KEY;
  if (typeof encoded !== 'string' || !encoded.trim()) {
    const error = new Error('KEY_BYOK_ENCRYPTION_KEY must be configured before provider credentials can be saved or used.');
    error.code = 'BYOK_ENCRYPTION_NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }
  let key;
  try { key = Buffer.from(encoded.trim(), 'base64url'); } catch {}
  if (!key || key.length !== KEY_BYTES) {
    const error = new Error('KEY_BYOK_ENCRYPTION_KEY must be a 32-byte base64url value.');
    error.code = 'BYOK_ENCRYPTION_KEY_INVALID';
    error.status = 503;
    throw error;
  }
  return key;
}
function associatedData({ workspaceId, connectionId }) {
  if (typeof workspaceId !== 'string' || !workspaceId || typeof connectionId !== 'string' || !connectionId) throw new TypeError('Workspace and provider connection IDs are required for credential encryption.');
  return Buffer.from(JSON.stringify([workspaceId, connectionId]), 'utf8');
}
export function encryptProviderSecret(secret, scope) {
  if (typeof secret !== 'string' || !secret.trim()) throw new TypeError('A provider API key is required.');
  const nonce = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, masterKey(), nonce);
  cipher.setAAD(associatedData(scope));
  const ciphertext = Buffer.concat([cipher.update(secret.trim(), 'utf8'), cipher.final()]);
  return { secret_ciphertext: ciphertext.toString('base64url'), secret_nonce: nonce.toString('base64url'), secret_tag: cipher.getAuthTag().toString('base64url'), encryption_key_version: 1 };
}
export function decryptProviderSecret(row, scope) {
  if (!row?.secret_ciphertext || !row?.secret_nonce || !row?.secret_tag) {
    const error = new Error('This provider has no saved API key. Reconnect it to continue.');
    error.code = 'PROVIDER_CREDENTIAL_MISSING';
    error.status = 409;
    throw error;
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, masterKey(), Buffer.from(row.secret_nonce, 'base64url'));
    decipher.setAAD(associatedData(scope));
    decipher.setAuthTag(Buffer.from(row.secret_tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(row.secret_ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    const error = new Error('The saved provider credential could not be decrypted. Reconnect this provider after checking the server encryption key.');
    error.code = 'PROVIDER_CREDENTIAL_DECRYPTION_FAILED';
    error.status = 503;
    throw error;
  }
}
