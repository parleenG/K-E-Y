# K.E.Y Production Readiness Audit — 15 December 2026

## Executive summary

This audit extends the provider/Gemini/theme recovery work with a broader frontend, backend, database-permissions, authentication, worker, and release-operations review.

The audit found and corrected a serious database privilege issue and a cross-account browser-cache isolation risk. It also removes dormant MAX code and dependencies from the active K.E.Y workspace and hardens production API health and shutdown behavior.

**The repository changes are committed on `fix/key-production-hardening-audit`.** The live Supabase account-consent read grant and privilege hardening were applied and verified. The application test suite, lint, production build, Android browser behavior, and a live provider-key round trip have not yet been run on this branch because no working project test runner or CI result is available in the current environment. This report distinguishes completed fixes from the remaining launch gates.

## Confirmed findings and fixes

### 1. Browser-facing Supabase roles held unnecessary table privileges

**Severity: Critical security hardening**

Direct database privilege inspection showed that `anon` and `authenticated` had `TRUNCATE`, `TRIGGER`, `REFERENCES`, and `MAINTAIN` privileges on many public application tables. RLS does not protect `TRUNCATE`; those privileges were unnecessary because K.E.Y uses restricted backend database roles for application access.

**Fix applied to the live Supabase project:**

- Revoked all table privileges from `anon` and `authenticated` across the existing `public` schema.
- Revoked default table privileges for objects created by the `postgres` migration role.
- Verified that both browser-facing roles now have no table privileges across the inspected public tables.
- Verified that `key_app_runtime` retains the SELECT/INSERT/UPDATE/DELETE grants it needs for application operations.
- Added migration `033_public_api_privilege_hardening.sql` and a schema regression test.
- Applied the previously unapplied `032_account_consent_reads_and_telemetry.sql`, restoring the restricted runtime role's required SELECT grant for consent-history reads. Both migrations are now recorded in `public.schema_migrations` (35 applied migration filenames total).

No application rows were deleted or changed.

**Scope note:** the connected database role cannot alter default privileges owned by `supabase_admin`; it is not a member of that role. Existing table grants are revoked. The repository migration runner creates application tables as `postgres`, whose defaults are now hardened. If future application tables are created manually as `supabase_admin`, its default ACL must be reviewed by a role with the required membership.

### 2. Cross-account browser snapshot leakage

**Root cause:** local workspace snapshots used global browser keys without recording which authenticated account owned them. A second person signing into the same browser could inherit stale project, memory, chat-session, or build state, and the workspace migration path could copy that state into the second account.

**Fix implemented:**

- Added a local snapshot owner marker tied to the authenticated user ID.
- On account change, clears the old workspace snapshot before server synchronization can migrate it.
- Blocks workspace synchronization until the local snapshot owner matches the authenticated account.
- Persists the authenticated server workspace ID after ownership is established.
- Adds regression tests for snapshot cleanup and provider snapshot sanitization.

### 3. Provider metadata snapshot safety

**Root cause:** the previous browser cache used a denylist of known secret property names. An unknown credential-like property could be copied into local storage.

**Fix implemented:**

- Provider snapshots now use a strict metadata allowlist.
- API keys, encrypted credentials, tokens, refresh tokens, arbitrary nested objects, and unknown fields are not persisted.
- The backend remains authoritative for active provider connection status and volatile credential sessions.

### 4. Production API lifecycle and health reporting

**Fix implemented:**

- Production API binding defaults to `0.0.0.0`; development continues to default to loopback. `API_HOST` is left blank in the example environment so the correct mode-specific default applies.
- The full-page authentication screen now follows the dark palette even though it renders outside the authenticated workspace shell.
- The Help Center is loaded on demand as a separate frontend chunk instead of being included in the initial app bundle.
- Production health now requires the task worker to be ready, not merely the database to respond.
- Both legacy and versioned health endpoints use the same readiness check.
- Graceful shutdown stops accepting new requests, gives active connections time to drain, stops the worker, closes the credential broker, and closes the PostgreSQL pool.
- `KEY_WORKER_DATABASE_URL` is explicitly documented as required for production readiness.

### 5. Origin allowlist consistency

**Root cause:** several mutation routes compared the request Origin against the entire `WEB_ORIGIN` string. That contradicted the shared origin-policy helper, which supports a comma-separated list of canonical production origins.

**Fix implemented:** chat sessions, runs, builds, workspace mutations, and account consent updates now use the canonical `createAllowedOrigins` / `isAllowedOrigin` policy, consistent with auth and provider routes.

### 6. MAX isolation

MAX is no longer part of the active K.E.Y runtime.

- Moved MAX frontend source, 3D character, CSS, utility tests, backend inference route, inference adapter, backend tests, and their minimal support adapters into the top-level `max/` workspace.
- Added independent MAX frontend/backend package manifests and a MAX-only environment example.
- Removed MAX route and source syntax checks from K.E.Y's active backend package.
- Removed MAX 3D dependencies from the K.E.Y root dependency manifest.
- Removed MAX marketing/UI references and unused MAX dark-theme overrides from active K.E.Y files.
- Removed the unused legacy `ProvidersPage`, `ProviderLogo`, and stale App backup file.

The existing MAX database tables and historical migrations are retained as dormant schema. Some later shared RLS migrations reference those tables; deleting them from the live database or rewriting applied migration history would be unsafe. MAX runtime code is isolated; schema cleanup belongs in a separately reviewed migration when MAX receives its own database.

### 7. Earlier fixes retained

This branch includes the prior fixes from the dependent stability branch:

- `<Strong>` replaced with native `<strong>`.
- Destructive Recovery screen and “Reset Local Snapshot” action removed.
- Full-screen branded session-restoration splash removed.
- Workspace identity and local snapshots preserved across refresh.
- Provider list and build hydration stale-response guards retained.
- Unsupported global event-stream request removed.
- Gemini is not marked connected without an authenticated server connection.
- Dark palette and major dark-surface overrides retained.

## Database and backend security observations

- RLS is enabled and forced on the application tables inspected, except the internal `users` and `schema_migrations` tables; browser roles have no direct table privileges on either.
- The `key_auth_lookup_user` security-definer function is not executable by browser roles; its restricted application grant is retained.
- The account-consent history endpoint now has the required SELECT permission for `key_app_runtime`; `anon` and `authenticated` remain denied.
- Provider keys remain in volatile backend credential sessions, not PostgreSQL or browser storage.
- The provider workspace row-lock privilege failure remains fixed without broadening the restricted runtime role.
- Workspace routes use authenticated membership-scoped transactions and parameterized SQL.
- The API rejects client-supplied `x-byok-key` headers.
- Supabase warning-level advisor checks returned no findings, but direct ACL inspection found the issue described above; advisor output alone is not treated as a complete audit.

## Production launch gates still requiring configuration or runtime evidence

These are specific work items, not claims that the application is already production-ready.

1. **Execute and verify the complete test pipeline on this branch:** `npm ci`, `npm run lint`, `npm test`, `npm run build`, and the database-role smoke test. No CI run/status was returned for this branch at audit time.
2. **Verify the real provider lifecycle:** add a provider key locally, validate it, list it after refresh, run a prompt, renew the session, disconnect, and confirm the key never appears in local storage, logs, database rows, or API responses.
3. **Configure the production worker:** set a dedicated `KEY_WORKER_DATABASE_URL` using the restricted `key_worker` role. Production health intentionally remains degraded until the worker starts successfully.
4. **Choose and link the hosting project:** the connected Vercel account currently has no Git-linked K.E.Y project. K.E.Y's Express API, long-lived SSE streams, and embedded worker need a long-running Node host or a deliberate worker/API split; a basic serverless frontend deployment alone is insufficient.
5. **Decide credential-broker topology:** the current provider credential broker and rate limiter are process-local. This is a single-instance design. Restarts clear provider sessions; multiple instances do not share credential sessions or rate limits. Multi-instance/global deployment needs a secure shared ephemeral credential broker and shared rate-limit store.
6. **Complete account security workflows:** email verification issuance/verification, password reset, and optional MFA are not implemented. Login currently accepts accounts whose email is unverified.
7. **Implement privacy controls:** account export and account deletion endpoints are not implemented; the UI controls remain unavailable.
8. **Resolve remaining incomplete API/UI capabilities:** invitations, server metrics, and a legal-document API are not currently mounted. Keep those surfaces explicitly unavailable until the routes exist.
9. **Review legal and operational launch content:** publish reviewed Terms, Privacy, retention, incident-response, and abuse-handling procedures before global registration.
10. **Verify Android and desktop rendering:** visually inspect both themes, auth restore, provider flows, chat history, workspace switching, and responsive navigation on the target devices.

## Required production environment

At minimum, the deployment must provide:

- `DATABASE_URL` and `MIGRATION_DATABASE_URL` with TLS enabled (`DATABASE_SSL=true`).
- A dedicated least-privilege `KEY_WORKER_DATABASE_URL`.
- `WEB_ORIGIN` containing the exact production frontend origin(s), comma-separated only when required.
- `API_HOST=0.0.0.0` (or leave unset to use the production default).
- `TRUST_PROXY=true` only when the service is behind a trusted reverse proxy.
- A durable deployment process that keeps the API and worker alive and supports SSE connections.

Never commit populated environment files or provider credentials.

## Validation record

| Area | Result |
|---|---|
| Live Supabase browser-role table privileges | **Revoked and verified** |
| Account-consent runtime SELECT grant (migration 032) | **Applied and verified** |
| Restricted backend runtime grants | **Verified retained** |
| Cross-account snapshot guard | **Implemented; tests added, not executed here** |
| Provider snapshot allowlist | **Implemented; tests added, not executed here** |
| MAX active runtime isolation | **Source moved and active imports/routes removed** |
| Targeted static source assertions | **25/25 passed** |
| Production API host/health/shutdown | **Implemented; runtime test pending** |
| Multi-origin mutation policy | **Implemented; runtime test pending** |
| Frontend/backend test suites | **Not executed on this branch** |
| Latest GitHub Actions run | **The latest exact-head run failed before job initialization; no steps/logs were available** |
| Lint and production build | **Not executed on this branch** |
| Android/desktop visual QA | **Not executed** |
| Live provider-key round trip | **Not executed** |
| Production deployment | **Not performed** |

## Change boundaries

- No production application rows were deleted or modified.
- The live database changes were applying the missing account-consent read grant (032), revoking unnecessary privileges from browser-facing roles, and hardening the `postgres` role's future table defaults.
- No provider secrets, email credentials, hosting secrets, DNS records, or paid services were created.
- MAX data/schema was not dropped.
