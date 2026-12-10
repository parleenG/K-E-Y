CREATE OR REPLACE FUNCTION key_auth_lookup_user(p_email text)
RETURNS TABLE (
 id uuid,email text,display_name text,password_hash text,status text,
 email_verified_at timestamptz,created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
 SELECT u.id,u.email,u.display_name,u.password_hash,u.status,u.email_verified_at,u.created_at
 FROM public.users u WHERE lower(u.email)=lower(p_email) LIMIT 1
$$;
REVOKE ALL ON FUNCTION key_auth_lookup_user(text) FROM PUBLIC;
