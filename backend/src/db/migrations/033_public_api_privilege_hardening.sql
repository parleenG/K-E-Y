-- K.E.Y accesses application data through restricted backend roles.
-- Browser-facing Supabase roles must not hold table privileges that bypass RLS.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- The repository migration runner applies future application migrations as postgres.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
