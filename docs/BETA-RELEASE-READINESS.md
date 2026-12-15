# K.E.Y. beta release readiness

Status: **BLOCKED — engineering foundation exists; production operations and several user-facing services are not ready.**

This checklist is the release source of truth for the private/open beta. Do not mark a gate complete from a local Vite build alone. Every completed item must link to a passing test, configuration check, or deployment evidence.

## Current verified state

- Git branch: `feat/hybrid-operations-frontend`.
- Supabase project is active and healthy. Supabase security, performance, and health checks currently report no findings.
- Runtime database roles `key_app_login`, `key_app_runtime`, `key_worker_login`, and `key_worker` exist without superuser, role-creation, database-creation, replication, or RLS-bypass privileges.
- Public tables currently have RLS enabled. `users` and `schema_migrations` are not FORCE RLS, but the runtime role is not the table owner; anon/authenticated have no direct table privileges in the inspected public schema.
- Public security-definer functions inspected have fixed search paths and are not executable by anon/authenticated.
- The app has a separate PostgreSQL worker and requires a shared volatile Redis-compatible credential/rate-limit broker.
- Registration now requires explicit Terms/Privacy version acceptance and stores that consent in the account-creation transaction. Consent history reads and optional telemetry preferences have been added with migration `023_account_consent_reads_and_telemetry.sql`; these changes still need a passing database-backed test run.
- The latest GitHub Actions runs fail before any job steps are reported; logs are unavailable. These are not usable test results.
- The connected Vercel account currently has no K.E.Y. project, deployment, or registered domain visible.
- The repository has no checked-in production hosting manifest.

## Blocking gates

### 1. Account and legal readiness

- [ ] Publish reviewed Terms of Service and Privacy Policy. The current `/api/v1/legal` endpoint is not mounted, so the legal center has no policy catalogue.
- [ ] Confirm the product's 18+ eligibility policy and launch jurisdictions with qualified counsel. The API currently enforces an 18+ date-of-birth gate and stores attestation evidence.
- [ ] Implement email verification and password recovery using a verified sender domain. These flows are not available; accounts currently remain unverified.
- [ ] Implement and test account data export and account deletion. The UI controls are intentionally disabled because the API endpoints are not implemented.
- [ ] Add a real support/security contact and abuse-reporting path.

### 2. Deployment and infrastructure

- [ ] Select the hosting platform and create production and preview environments.
- [ ] Deploy the React frontend, Express API, and background worker as separate appropriate services.
- [ ] Provision a private Redis-compatible broker shared by API and worker. It must support the application's required configuration checks and run with RDB/AOF persistence disabled, `noeviction`, TLS, authentication, and private networking.
- [ ] Configure the existing Supabase PostgreSQL project with restricted API and worker connection strings; keep migration credentials separate.
- [ ] Configure production environment variables, trusted proxy topology, allowed web origin, TLS, and cookie behavior.
- [ ] Register or connect the approved domain, configure DNS, HTTPS, redirects, and renewal.
- [ ] Configure backups and perform a restore rehearsal before storing beta users' work.

### 3. Product services that are not implemented or not configured

- [ ] Email verification and recovery provider.
- [ ] Billing/checkout/webhooks. Paid plans must remain unavailable until implemented and tested.
- [ ] Workspace invitations and email delivery. Invitation controls currently remain unavailable.
- [ ] Metrics/telemetry API and operational alerting. The SRE page must continue to show unavailable rather than invent data.
- [ ] General secure file/object storage and document extraction. Do not advertise unsupported upload formats.
- [ ] MAX managed inference configuration. MAX chat requires server-side model endpoint, API key, and model ID; never put these secrets in frontend variables.
- [ ] MAX Pro subscription and monitoring entitlements. Do not charge for or advertise these as active until server-side billing verification exists.

### 4. Database and release engineering

- [ ] Reconcile migration history: the live database's `public.schema_migrations` contains `023_max_workspace_index.sql` through `031_foreign_key_lookup_indexes.sql`, which are not present in the repository's `backend/src/db/migrations` directory. The new `023_account_consent_reads_and_telemetry.sql` is separate and does not recover those missing sources. Determine whether these are still required, recover their source, and make fresh-database setup reproducible. Do not drop live tables or rewrite migration history during this audit.
- [ ] Run every database integration test against a disposable PostgreSQL database with no skipped tests.
- [ ] Run lint, production build, backend tests, frontend tests, and database role smoke tests.
- [ ] Restore a usable CI run. Current GitHub Actions failures happen before job steps and provide no logs.
- [ ] Add browser-level smoke coverage for desktop and narrow mobile layouts, including authentication and a full orchestration run.
- [ ] Verify tenant isolation with two independent accounts and workspaces.
- [ ] Verify credential redaction, Redis-loss behavior, worker restart/retry, session expiry/revocation, rate limits, and provider error handling.

## Beta scope until blockers are cleared

- Treat the release as a free beta. Keep checkout and paid entitlements disabled.
- Do not promise invitations, account export/deletion, email verification/recovery, telemetry dashboards, or document extraction until the corresponding backend services exist.
- Keep the 18+ gate enforced. Do not weaken it to simplify testing.
- Do not claim a run is semantically verified unless the verification stage actually performed that check.
- Do not use real provider credentials in tests. Use disposable provider test credentials and never paste secrets into support chats or source control.

## Manual beta acceptance test

1. Create two eligible test accounts in separate browsers.
2. Confirm registration requires explicit Terms acceptance and the server stores the matching version.
3. Sign in, reload, open a second browser session, and revoke one session without affecting the other.
4. Confirm each account can see only its own workspace, projects, agents, runs, memories, provider connections, builds, and usage.
5. Connect a disposable BYOK provider key; verify it is never returned by the API or written to browser storage/PostgreSQL.
6. Submit a small orchestration run, watch persisted events, cancel a run, and inspect the final deliverable and verification status.
7. Restart the volatile broker in a test environment and confirm provider sessions fail closed and request reconnection.
8. Test desktop, tablet, and narrow mobile widths, keyboard navigation, reduced motion, refresh, and recoverable service-outage states.
9. Verify backup restoration and production health/alerting before inviting non-developer testers.

## Domain and account details still required

- Approved domain name and registrar access (or explicit approval of a quoted purchase).
- Hosting platform choice and acceptable monthly infrastructure budget.
- Verified support/sender email and legal publisher/controller contact details.
- Reviewed Terms/Privacy text and the jurisdictions the beta will accept.
