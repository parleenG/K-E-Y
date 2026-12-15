# K.E.Y. global release readiness

Status: **BLOCKED — do not publish a global production release until every critical gate below has evidence.**

This document is the release source of truth for the first public global release. A successful local frontend build is not sufficient. Every completed gate must link to a passing test, verified configuration, reviewed policy, or production deployment record.

## Confirmed launch decisions and current environment

- Launch target: **full global release with a permanently free product model and every advertised capability enabled**. This is not a free-only or reduced-feature launch.
- Current development architecture: **single API process + Supabase/PostgreSQL + process-local volatile BYOK memory**. Multi-instance production topology is not yet approved.
- Existing Supabase project: zlmrqkndtwykunetuvnh, region ap-southeast-2, currently on the Free plan. Existing project data must be preserved; do not replace or reset this project as a shortcut.
- Connected Vercel team is currently on Hobby and has no K.E.Y. Git-linked project or deployment. Vercel Hobby is restricted to personal/non-commercial use; a commercial launch therefore requires an approved eligible plan before production use. See https://vercel.com/docs/plans and https://vercel.com/pricing.
- Supabase Free does not include automatic daily database backups. Supabase documents daily backups with seven days of retention on Pro; the current production-data plan must include verified off-site backups and a restore rehearsal. See https://supabase.com/docs/guides/platform/backups.
- Vercel documents Services and Daemons for running app services and background workers. Validate their availability, region, resource limits, and costs for the selected team before relying on them; do not assume a persistent worker can run as a request function. See https://vercel.com/docs/daemons.
- The live application-owned public.schema_migrations ledger contains 35 applied migration filenames, including historical duplicate numeric prefixes (010_* and 013_*) and the applied MAX/provider migrations through 031_*. Migrations 032_account_consent_reads_and_telemetry.sql and 033_public_api_privilege_hardening.sql are now applied and recorded. MAX schema remains historical/dormant; MAX runtime source is isolated under max/.
- Latest GitHub Actions attempts still terminate before any workflow step is reported. Existing issue #81 tracks runner initialization; this is an Actions execution/availability blocker, not evidence of an application test failure.
- Supabase project health checks completed. Current advisor output includes an informational RLS-enabled/no-policy notice for the private migration ledger and unused-index notices; no critical or warning security findings were returned by that check.
- No application rows were changed. The live database received the account-consent read grant (migration 032) and browser-role privilege revocation/default hardening (migration 033); no deployment, DNS, or paid service was created.

## Dependency-ordered implementation roadmap

1. **Migration and CI integrity** — verify all 35 applied migration sources against the application ledger; execute the complete migration chain on an isolated disposable PostgreSQL database; test migrations 032 and 033 there; resolve GitHub Actions runner startup and obtain exact-head CI evidence.
2. **Identity, legal delivery, and account lifecycle** — implement versioned legal-policy delivery, email verification, password recovery, account export/deletion, and verified transactional email. These depend on approved legal content, a verified sender domain/provider, retention rules, and support/security contact details.
3. **Security and operational resilience** — complete two-tenant isolation tests, auth/session and origin/CSRF review, secret redaction/non-persistence tests, API process restart/reconnect tests, worker retry/idempotency tests, backup automation, isolated restore rehearsal, monitoring, alerts, and incident/rollback runbooks.
4. **Free product services** — billing and payment collection are intentionally out of scope. Remove paid entitlements and provider-count quotas. MAX is deferred and isolated under max/; do not configure or include MAX inference credentials in the K.E.Y release.
5. **Remaining advertised capabilities** — complete and verify workspace invitations/email delivery, private file storage and document processing, and every other advertised K.E.Y workflow. MAX monitoring/alerts are out of the active K.E.Y release scope. Every visible feature must have a real tested backend path.
6. **Production topology** — configure frontend/API services and an in-process worker topology, Supabase production controls, environment isolation, DNS/domain, and operational monitoring. Do not horizontally scale until a secure credential-sharing design is approved. Verify regions and latency before finalizing topology.
7. **Global release certification** — run backend/frontend/integration/E2E tests on exact release commit; mobile/desktop/browser/accessibility checks; two-account isolation; free-access and BYOK provider-cost disclosure scenarios; load/resilience/security scans; restore drill; legal/privacy review for target jurisdictions; and a signed release checklist.
8. **Controlled launch** — only after the user approves the quoted recurring/usage costs, plan upgrades, domain, final production migration plan, and exact deployment commit. Stage, smoke-test, monitor, and retain rollback capability before promoting.

## Decisions still required before production provisioning

- Vercel plan upgrade approval and an acceptable monthly/usage ceiling.
- Supabase plan/compute approval and acceptable monthly/usage ceiling; backup and recovery requirements.
- Secure multi-instance credential-sharing design and abuse-control architecture, if horizontal scaling is required.
- Domain name and registration approval.
- Transactional email provider and verified sender/support/security addresses.
- No billing provider or merchant account is required. Document BYOK provider charges transparently.
- Target launch jurisdictions and approved legal policy text.

## Verified engineering baseline

- Repository: `parleenG/K-E-Y`.
- Integration baseline: `feat/hybrid-operations-frontend`, commit `276957714a6d33098410cabf4a34edf1d19d845e`.
- Current migration-recovery work is isolated on `fix/reconcile-db-migration-history`.
- Supabase project is active and healthy. Previous security, performance, and health checks reported no findings.
- Restricted runtime database roles `key_app_login`, `key_app_runtime`, `key_worker_login`, and `key_worker` exist without superuser, role-creation, database-creation, replication, or RLS-bypass privileges.
- Public tables inspected have RLS enabled. The runtime role is not the owner of `users` or `schema_migrations`; anon/authenticated have no direct table privileges in the inspected public schema.
- Registration requires explicit Terms/Privacy version acceptance and stores consent transactionally.
- The live application migration ledger contains 35 entries, including migrations 032 and 033. Historical source files for migrations 023–031 remain in the migration history because later shared RLS hardening references the dormant MAX tables.
- Migrations 032 and 033 were applied to the live project and recorded in `public.schema_migrations`. Migration 032 grants the restricted runtime role consent-history reads; migration 033 removes browser-role table privileges and hardens `postgres` default table grants.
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

- [ ] Obtain approval for the required commercial Vercel plan and provision isolated production, preview, and staging environments.
- [ ] Deploy the React frontend, Express API, and background worker as separate services with health checks and restart policies.
- [ ] Design and independently review secure credential access and distributed rate limiting before enabling multiple API instances.
- [ ] Approve and configure a production-capable Supabase plan/compute tier with verified backups; retain the existing project/data and use restricted API and worker connection strings. Keep migration credentials separate and unavailable to application runtime services.
- [ ] Configure production environment variables, trusted proxy topology, allowed origins, secure cookies, request limits, and TLS.
- [ ] Register the approved global brand domain only after naming and legal clearance; configure DNS, HTTPS, redirects, renewal, and domain monitoring.
- [ ] Configure automated backups, retention, point-in-time recovery where available, and complete a documented restore rehearsal.
- [ ] Establish uptime checks, error monitoring, structured logs, alert routing, on-call ownership, and incident runbooks.
- [ ] Define regional hosting, data residency, and cross-border data-transfer decisions for the markets being served.

### 3. Product capabilities and commercial controls

- [x] MAX is isolated outside the K.E.Y runtime. Do not add MAX routes, UI imports, dependencies, or inference secrets to the K.E.Y deployment.
- [x] No payment collection or checkout path is part of the free-only product.
- [x] Remove subscription entitlements and quotas; retain security throttles, abuse controls and server-authoritative usage reporting.
- [ ] Implement workspace invitations and verified email delivery, or remove unavailable invitation affordances from the release UI.
- [ ] Implement operational metrics and alerting. Never fabricate uptime, spend, worker, or usage telemetry.
- [ ] Implement private object storage, upload limits, malware/content validation, access controls, retention, and document extraction before advertising document workflows.
- [x] MAX is deferred; MAX access and monitoring are not advertised or part of this K.E.Y release.
- [ ] Confirm provider terms, supported model/provider catalogue, regional availability, and user-facing cost disclosures.

### 4. Database and release engineering

- [ ] Validate the recovered migration set on a disposable, empty PostgreSQL database from the first migration through 032.
- [ ] Confirm that migrations 023–031 match the live schema's recorded migration names and intended effects; do not replay already-applied migrations against production.
- [ ] Run the account-consent migration 032 in disposable integration testing and verify consent history and telemetry preference behavior.
- [ ] Restore a usable CI run. Current GitHub Actions failures occur before steps and provide no logs; diagnose account/runner availability separately from source-code failures.
- [ ] Run lint, production build, backend tests, frontend tests, database integration tests, and database-role smoke tests with no unexplained skips.
- [ ] Add browser-level end-to-end coverage for desktop and narrow mobile layouts, authentication, provider setup, a complete orchestration run, cancellation, and My Builds persistence.
- [ ] Verify tenant isolation with at least two independent accounts and workspaces across projects, agents, memories, runs, events, providers, builds, and usage.
- [ ] Verify credential redaction and non-persistence, API process restart/reconnect behavior, worker restart/retry, session expiry/revocation, rate limits, and provider error handling.
- [ ] Produce a dependency inventory/SBOM, scan dependencies and containers, and establish a vulnerability-remediation process.
- [ ] Document rollback, database recovery, secret rotation, key compromise, and service-outage procedures.

## Release acceptance test

1. Register two eligible test accounts and verify explicit policy acceptance is recorded with the correct version.
2. Verify email confirmation, password recovery, login, logout, session rotation, and revocation.
3. Confirm each account can access only its own workspaces, projects, agents, runs, memories, provider connections, builds, and usage.
4. Connect a disposable provider credential and verify it is never returned by APIs or persisted in browser storage or PostgreSQL.
5. Run an orchestration task end-to-end; inspect task handoffs, bounded shared context, persisted events, cancellation, final deliverable, and verification status.
6. Confirm MAX is absent from the active K.E.Y frontend, backend routes, dependency graph, and production environment.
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
- Approved hosting plan and acceptable monthly/usage ceiling; approved Supabase plan/compute budget.
- Verified sender/support email and legal publisher/controller contact details.
- Reviewed Terms/Privacy text and confirmed launch jurisdictions.
- Restricted database connection details and an approved secure credential architecture.
- MAX remains isolated in the top-level `max/` workspace; no MAX secret configuration is required for K.E.Y.
- No payment provider, merchant account, currency, tax, invoice or refund setup is needed for K.E.Y. itself.
