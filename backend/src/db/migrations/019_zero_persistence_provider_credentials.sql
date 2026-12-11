-- Provider connection rows retain non-secret routing metadata only.
-- Existing encrypted API-key material is intentionally removed; users reconnect once after upgrade.
ALTER TABLE provider_connections
  DROP COLUMN IF EXISTS secret_ciphertext,
  DROP COLUMN IF EXISTS secret_nonce,
  DROP COLUMN IF EXISTS wrapped_data_key,
  DROP COLUMN IF EXISTS encryption_key_version;
