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

-- Grant only the encrypted credential columns to restricted roles when those roles
-- exist. Fresh CI databases do not provision Supabase runtime logins; deployments do.
DO $byok_grants$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['key_app_login','key_app_runtime'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format(
        'GRANT SELECT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version), INSERT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version), UPDATE (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version) ON TABLE provider_connections TO %I',
        role_name
      );
    END IF;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['key_worker','key_worker_login'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format(
        'GRANT SELECT (secret_ciphertext, secret_nonce, secret_tag, encryption_key_version) ON TABLE provider_connections TO %I',
        role_name
      );
    END IF;
  END LOOP;
END
$byok_grants$;
