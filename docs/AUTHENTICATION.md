# Authentication and sessions

Implemented endpoints: POST /api/v1/auth/register, POST /api/v1/auth/login, GET /api/v1/auth/me and POST /api/v1/auth/logout.

Passwords use Node.js scrypt (N=16384, r=8, p=1, 64-byte output and unique salts). Session secrets contain 256 bits of randomness; only SHA-256 digests are stored. The HttpOnly cookie contains a user UUID identifier plus an opaque secret; the identifier alone grants no access. Cookies use Path=/, HttpOnly, SameSite=Lax and Secure in production, with a __Host- prefixed production name. Sessions expire after 30 days and logout revokes the current session.

Registration creates a personal workspace and owner membership in the same transaction as the account and initial session. RLS context is transaction-local. Auth endpoints are rate limited and mutation requests check the configured frontend Origin.

Migration 002 creates key_auth_lookup_user(text), a SECURITY DEFINER function with fixed search_path. PUBLIC execution is revoked. Grant it to the dedicated API runtime role during deployment: GRANT EXECUTE ON FUNCTION key_auth_lookup_user(text) TO key_app_runtime;

Run migrations with a separate schema-owner role. The API runtime role must not own tables, be superuser, or have BYPASSRLS. Do not deploy using migration-owner credentials.

Not implemented: email verification/reset delivery, MFA/passkeys, device/session management, account recovery, workspace switching/invitations, billing. Registration currently permits unverified accounts; do not enable paid production use until verification and recovery are complete. Production also needs HTTPS, managed PostgreSQL, secrets management, backups and monitoring.
