CREATE TABLE account_consents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 document_type text NOT NULL CHECK (document_type IN ('terms_and_privacy_bundle','marketing_communications')),
 document_version text NOT NULL,
 granted boolean NOT NULL,
 lawful_basis text NOT NULL CHECK (lawful_basis IN ('contract','consent')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_consents_user_history_idx ON account_consents (user_id,created_at DESC);
ALTER TABLE account_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY account_consents_self_access ON account_consents
 USING (user_id=NULLIF(current_setting('key.user_id',true),'')::uuid)
 WITH CHECK (user_id=NULLIF(current_setting('key.user_id',true),'')::uuid);
