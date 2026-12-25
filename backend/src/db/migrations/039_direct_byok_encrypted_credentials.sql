-- Direct BYOK: persist only authenticated ciphertext. The encryption key stays in API/worker environment.
ALTER TABLE provider_connections
  ADD COLUMN IF NOT EXISTS secret_ciphertext text,
  ADD COLUMN IF NOT EXISTS secret_nonce text,
  ADD COLUMN IF NOT EXISTS secret_tag text,
  ADD COLUMN IF NOT EXISTS encryption_key_version smallint;

ALTER TABLE provider_connections
  ADD CONSTRAINT provider_connections_secret_bundle_check
  CHECK (
    (secret_ciphertext IS NULL AND secret_nonce IS NULL AND secret_tag IS NULL AND encryption_key_version IS NULL)
    OR
    (secret_ciphertext IS NOT NULL AND secret_nonce IS NOT NULL AND secret_tag IS NOT NULL AND encryption_key_version = 1)
  ) NOT VALID;

-- Credentials held only in the former volatile broker cannot be recovered. Reconnect once to save them.
UPDATE provider_connections
SET status='needs_reconnect', last_validated_at=NULL, updated_at=now()
WHERE status='connected' AND secret_ciphertext IS NULL;

-- The API login/runtime roles may manage their own workspace credentials; workers need read access to execute queued tasks.
GRANT SELECT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version),
      INSERT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version),
      UPDATE (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version)
ON TABLE provider_connections TO key_app_login, key_app_runtime;
GRANT SELECT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version)
ON TABLE provider_connections TO key_worker, key_worker_login;
