ALTER TABLE users
 ADD COLUMN age_verified_at timestamptz,
 ADD COLUMN age_policy_version text;
