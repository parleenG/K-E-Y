# K.E.Y. global release readiness

Status: **BLOCKED — do not publish a global production release until every critical gate below has evidence.**

This document is the release source of truth for the first public global release. A successful local frontend build is not sufficient. Every completed gate must link to a passing test, verified configuration, reviewed policy, or production deployment record.

## Verified engineering baseline

- Repository: `parleenG/K-E-Y`.
- Integration baseline: `feat/hybrid-operations-frontend`, commit `276957714a6d33098410cabf4a34edf1d19d845e`.
- Current migration-recovery work is isolated on `fix/reconcile-db-migration-history`.
- Supabase project is active and healthy. Previous security, performance, and health checks reported no findings.
- Restricted runtime database roles `key_app_login`, `key_app_runtime`, `key_worker_login`, and `key_worker` exist without superuser, role-creation, database-creation, replication, or RLS-bypass privileges.
- Public tables inspected have RLS enabled. The runtime role is not the owner of `users` or `schema_migrations`; anon/authenticated have no direct table privileges in the inspected public schema.
- Registration requires explicit Terms/Privacy version acceptance and stores consent transactionally.
- The live application migration ledger contains migrations 001–031. Historical source files for migrations 023–031 have been recovered from Git history on `fix/reconcile-db-migration-history`; the account-consent migration is sequenced as 032.
- No live database schema was changed during migration-source recovery. Migration 032 is not yet applied.
- Last known local validation on the integration baseline: backend 98 passed / 8 skipped, frontend 111 passed, lint 0 errors / 29 warnings, production build succeeded. These results predate the migration-recovery branch and must be rerun.
- Latest GitHub Actions runs fail before any job steps are reported; no step logs are available. They are not evidence of code-test failure or success.
- The connected Vercel account previously showed no K.E.Y. project, deployment, or registered domain.
- No production hosting manifest is checked into the repository.

## Critical global-release gates

### 1. Identity, account security, and legal readiness

- [ ] Publish reviewed Terms of Service and Privacy Policy with versioning and effective dates.
- [ ] Mount and test the legal-policy API so the application can display the actual approved policy documents.
- [ ] Confirm the 18+ eligibility policy, launch jurisdictions, privacy obligations, and consumer-protection requirements with qualified counsel.
- [ ] Implement email verification using a verified sender domain; enforce verification where required by the account policy.
- [ ] Implement password recovery with secure, expiring, single-use tokens and abuse/rate limits.
- [ ] Implement and test account data export and account deletion, including related workspace data, provider metadata, sessions, and retention exceptions.
- [ ] Provide a real support contact, security-reporting channel, abuse-reporting process, and incident-response owner.
- [ ] Verify session rotation, expiry, revocation, cookie flags, CSRF protections, and production origin checks.

### 2. Production infrastructure and deployment

- [ ] Select the production hosting platform and create isolated production, preview, and staging environments.
- [ ] Deploy the React frontend, Express API, and background worker as separate services with health checks and restart policies.
- [ ] Provision a private Redis-compatible broker shared by API and worker. Require TLS, authentication, private networking, `noeviction`, and disabled RDB/AOF persistence for volatile credentials and rate-limit state.
- [ ] Configure Supabase PostgreSQL with restricted API and worker connection strings. Keep migration credentials separate and unavailable to application runtime services.
- [ ] Configure production environment variables, trusted proxy topology, allowed origins, secure cookies, request limits, and TLS.
- [ ] Register the approved global brand domain only after naming and legal clearance; configure DNS, HTTPS, redirects, renewal, and domain monitoring.
- [ ] Configure automated backups, retention, point-in-time recovery where available, and complete a documented restore rehearsal.
- [ ] Establish uptime checks, error monitoring, structured logs, alert routing, on-call ownership, and incident runbooks.
- [ ] Define regional hosting, data residency, and cross-border data-transfer decisions for the markets being served.

### 3. Product capabilities and commercial controls

- [ ] Configure MAX managed inference using server-side endpoint, API key, and model ID. Never expose these secrets in frontend variables or client responses.
- [ ] Implement and verify billing, checkout, subscription state, cancellations, refunds, tax handling, invoices, and signed webhook processing before enabling paid plans.
- [ ] Enforce plan entitlements, usage quotas, concurrency limits, spend limits, abuse controls, and server-authoritative cost reconciliation.
- [ ] Implement workspace invitations and verified email delivery, or remove unavailable invitation affordances from the release UI.
- [ ] Implement operational metrics and alerting. Never fabricate uptime, spend, worker, or usage telemetry.
- [ ] Implement private object storage, upload limits, malware/content validation, access controls, retention, and document extraction before advertising document workflows.
- [ ] Verify MAX plan entitlements and monitoring access server-side. Do not advertise or charge for MAX Pro capabilities that are not fully implemented.
- [ ] Confirm provider terms, supported model/provider catalogue, regional availability, and user-facing cost disclosures.

### 4. Database and release engineering

- [ ] Validate the recovered migration set on a disposable, empty PostgreSQL database from the first migration through 032.
- [ ] Confirm that migrations 023–031 match the live schema's recorded migration names and intended effects; do not replay already-applied migrations against production.
- [ ] Run the account-consent migration 032 in disposable integration testing and verify consent history and telemetry preference behavior.
- [ ] Restore a usable CI run. Current GitHub Actions failures occur before steps and provide no logs; diagnose account/runner availability separately from source-code failures.
- [ ] Run lint, production build, backend tests, frontend tests, database integration tests, and database-role smoke tests with no unexplained skips.
- [ ] Add browser-level end-to-end coverage for desktop and narrow mobile layouts, authentication, provider setup, a complete orchestration run, cancellation, and My Builds persistence.
- [ ] Verify tenant isolation with at least two independent accounts and workspaces across projects, agents, memories, runs, events, providers, builds, and usage.
- [ ] Verify credential redaction and non-persistence, Redis-loss behavior, worker restart/retry, session expiry/revocation, rate limits, and provider error handling.
- [ ] Produce a dependency inventory/SBOM, scan dependencies and containers, and establish a vulnerability-remediation process.
- [ ] Document rollback, database recovery, secret rotation, key compromise, and service-outage procedures.

## Release acceptance test

1. Register two eligible test accounts and verify explicit policy acceptance is recorded with the correct version.
2. Verify email confirmation, password recovery, login, logout, session rotation, and revocation.
3. Confirm each account can access only its own workspaces, projects, agents, runs, memories, provider connections, builds, and usage.
4. Connect a disposable provider credential and verify it is never returned by APIs or persisted in browser storage or PostgreSQL.
5. Run an orchestration task end-to-end; inspect task handoffs, bounded shared context, persisted events, cancellation, final deliverable, and verification status.
6. Confirm MAX uses only server-managed credentials and reports unavailable honestly when its managed inference configuration is absent.
7. Verify plan limits, usage metering, concurrency limits, cost reconciliation, and billing webhooks in a test environment.
8. Restart the volatile broker and worker in staging; verify fail-closed behavior, recovery, and safe reconnection.
9. Test desktop, tablet, and narrow mobile layouts, keyboard navigation, reduced motion, refresh, and recoverable outage states.
10. Restore a backup in an isolated environment and verify data integrity before enabling real users.
11. Complete security, privacy, legal, support, and operational sign-off for the intended launch jurisdictions.

## Launch policy

- Do not label the product globally launched until all critical gates have evidence and owners have signed off.
- Keep unsupported capabilities disabled and clearly disclosed; do not simulate completed services with placeholder success states.
- Keep the 18+ eligibility gate enforced unless a reviewed product/legal decision changes it.
- Do not claim semantic verification unless the verification stage actually performed that check.
- Do not use real customer provider credentials in tests. Use disposable test credentials and never place secrets in source control or support conversations.

## Decisions and access required before production setup

- Approved company/product brand and legally cleared domain.
- Hosting platform and acceptable monthly infrastructure budget.
- Verified sender/support email and legal publisher/controller contact details.
- Reviewed Terms/Privacy text and confirmed launch jurisdictions.
- Production Redis-compatible service and restricted database connection details.
- Server-side managed inference provider, endpoint, model, and secret configuration for MAX.
- Billing provider, merchant account, supported currencies, tax/invoice approach, and refund policy.
