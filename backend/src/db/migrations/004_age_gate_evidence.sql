ALTER TABLE users
 ADD COLUMN age_attested_at timestamptz,
 ADD COLUMN age_policy_version text;
