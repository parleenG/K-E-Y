ALTER TABLE provider_connections
 ADD COLUMN base_url text NOT NULL DEFAULT '',
 ADD COLUMN organization_id text;
