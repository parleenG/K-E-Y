-- Existing encrypted keys cannot be reused after the zero-persistence cutover.
-- Force every formerly-connected provider to reconnect into a volatile session.
UPDATE provider_connections
SET status='needs_reconnect', last_validated_at=NULL, updated_at=now()
WHERE status='connected';

-- Provider connection rows retain non-secret routing metadata only.
-- This permanently removes the live database columns containing encrypted API-key material.
ALTER TABLE provider_connections
  DROP COLUMN IF EXISTS secret_ciphertext,
  DROP COLUMN IF EXISTS secret_nonce,
  DROP COLUMN IF EXISTS wrapped_data_key,
  DROP COLUMN IF EXISTS encryption_key_version;
