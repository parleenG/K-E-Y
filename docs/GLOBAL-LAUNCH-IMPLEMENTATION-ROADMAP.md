# K.E.Y. global launch implementation roadmap

**Target:** Full global launch with a permanently free product model and every advertised feature.  
**Selected stack:** Vercel + Supabase + managed Redis-compatible volatile broker.  
**Release status:** BLOCKED. This roadmap is not a deployment or spending authorization.

## Non-negotiable preservation rules

- Preserve all existing Supabase data, user accounts, workspaces, provider metadata, runs, builds, consent history, and audit records.
- Do not reset, replace, truncate, or recreate the existing Supabase project.
- Do not apply production migrations until the exact migration set has passed on a disposable database, the diff has been reviewed, a backup/restore path is verified, and the user explicitly approves the production change.
- Never persist plaintext provider credentials in PostgreSQL, browser storage, logs, traces, analytics, or error responses. Keep provider credentials in the volatile shared broker with the existing 24-hour sliding TTL.
- Keep runtime database roles least-privileged and preserve RLS/tenant boundaries.
- Preserve provider entitlements exactly: Free 2 / Plus 4 / Pro 7 / Team 15 / Ultimate unlimited.
- MAX managed inference must use server-side platform credentials only. MAX must not silently use customer BYOK credentials and must not claim to execute Orchestrator workflows itself.
- Do not enable paid checkout or represent any capability as available until its complete server-side path and tests exist.
- No plan upgrades, paid purchases, domain registrations, production deployments, or production database mutations without explicit approval.

## Baseline recorded on 2026-12-15

| Area | Observed state | Consequence |
| --- | --- | --- |
| GitHub | Private repo parleenG/K-E-Y; integration baseline feat/hybrid-operations-frontend at 276957714a6d33098410cabf4a34edf1d19d845e | Keep work isolated in reviewable branches/PRs. |
| Migration recovery | PR #107 restores historical source files 023–031 and sequences the un-applied consent extension as 032 | Review and test on disposable PostgreSQL before any production migration. |
| Application migration ledger | 33 applied filenames read from public.schema_migrations; existing data was not changed | Compare exact filenames and source content before rollout. |
| Supabase | Existing project is healthy, region ap-southeast-2, organization plan Free | Do not reset it. Free tier lacks automatic daily backups; plan and backup upgrade require approval. |
| Supabase security | Public application tables inspected have RLS enabled; current advisor checks complete, with informational ledger/unused-index notices | Continue least-privilege and tenant-isolation verification; do not remove indexes just because they are currently unused. |
| Vercel | Connected team is Hobby; no K.E.Y. project/deployment/domain | Hobby is non-commercial only. Commercial launch requires approved eligible plan and spend controls. |
| CI | GitHub Actions verify jobs fail before reporting any steps/logs; issue #81 tracks it | Diagnose runner/account availability. Do not alter application tests to disguise a runner startup failure. |
| Product services | MAX managed inference provider, billing provider, email provider, Redis vendor, and domain are not configured/selected | Complete provider-neutral implementation where safe; provisioning and paid activation wait for approvals. |

## Phase 0 — Release control and repository baseline

**Depends on:** user launch decision (confirmed).

- [ ] Keep the integration branch and production branch separate; do not merge stacked drafts indiscriminately.
- [ ] Review PR #107 and its migration recovery diff.
- [ ] Record exact commit SHAs for every release candidate.
- [ ] Inventory all advertised UI features against registered API routes, backend handlers, worker jobs, storage paths, and tests.
- [ ] Identify placeholders, 501_NOT_IMPLEMENTED routes, disabled controls, and any client-only state presented as persistent.
- [ ] Keep a single release readiness document with evidence links and a clear BLOCKED/READY status.

**Exit criteria:** a reproducible baseline, feature-to-API inventory, migration map, and explicit list of unimplemented advertised capabilities.

## Phase 1 — Database migration integrity and CI

**Depends on:** Phase 0.

- [x] Compare all 33 filenames in the live application ledger with source files in Git: all 33 applied filenames have matching sources; the only additional SQL source is unapplied migration 032. Record SHA-256 hashes for the exact source files used for fresh installs remains open.
- [ ] Review the historical duplicate numeric prefixes (010 and 013) and confirm the runner keys migrations by full filename, not numeric prefix alone.
- [ ] Confirm migrations 023–031 match the schema already present in the live project; they must not be replayed against production.
- [ ] Run migrations 001 through 032 in a new disposable PostgreSQL 17 database using the same runner and environment variables as CI.
- [ ] Verify migration 032 changes only the intended consent constraint and runtime read permission; verify pre-existing consent rows remain intact.
- [ ] Add migration assertions for roles, RLS, grants, indexes, constraints, and application-ledger entries.
- [ ] Diagnose GitHub Actions runner initialization with repository/account Actions settings and GitHub service/usage status. Rerun harmless CI only after runner allocation works.
- [ ] Run lint, backend tests, frontend tests, build, DB integration tests, role smoke tests, and SBOM generation on the exact candidate SHA.

**Exit criteria:** fresh database builds cleanly; the existing live ledger maps one-to-one to source; migration 032 passes in isolation; exact-head CI runs every step and passes.

## Phase 2 — Identity, legal content, and account lifecycle

**Depends on:** Phase 1 and approved legal/content/provider decisions.

- [ ] Implement a versioned legal-policy API returning the actual approved Terms, Privacy Policy, acceptable-use policy, subprocessors, and effective dates.
- [ ] Keep required Terms/Privacy acceptance separate from optional marketing and telemetry preferences.
- [ ] Add email verification using single-use, expiring, hashed tokens and verified transactional email. Enforce verified state according to the approved account policy.
- [ ] Add password recovery with single-use, expiring tokens, generic responses to avoid account enumeration, rate limits, and audit events.
- [ ] Add account export with a documented machine-readable format and tenant-scoped authorization.
- [ ] Add account deletion with confirmation, re-authentication, idempotency, cascade/retention rules, provider metadata cleanup, session revocation, and auditable completion.
- [ ] Review session expiry/rotation/revocation, cookie flags, CSRF/origin protection, and auth abuse limits.
- [ ] Provide verified support, privacy, security-reporting, and abuse-reporting contact paths.

**Exit criteria:** full account lifecycle works end-to-end; consent is versioned; exports/deletion are tested without leaking cross-tenant data; reviewed legal content is actually served.

## Phase 3 — Security, data protection, and resilience

**Depends on:** Phase 1; identity work proceeds alongside.

- [ ] Run two-account/two-workspace isolation tests across projects, agents, runs, tasks, events, chat, memory, builds, providers, usage, monitoring, and account endpoints.
- [ ] Test RLS and grants using the actual restricted API and worker login roles, not only the migration owner.
- [ ] Verify provider secrets are never stored in localStorage, sessionStorage, Postgres, logs, traces, analytics, or error payloads.
- [ ] Verify Redis uses TLS, authentication, private networking, noeviction, and disabled RDB/AOF persistence; test restart and credential-expiry behavior.
- [ ] Test API/worker outage, queue retry, lease fencing, idempotency, cancellation, duplicate delivery, and recovery after process termination.
- [ ] Configure Supabase backups and complete an isolated restore rehearsal. Include object storage separately because database backups do not contain Storage API objects.
- [ ] Define retention/deletion schedules for account data, runs, logs, memory, builds, and stored documents.
- [ ] Add redacted structured logs, uptime checks, error monitoring, queue-age/worker/Redis/database/provider alerts, and incident response runbooks.
- [ ] Add dependency and container vulnerability scans, SBOM review, secret scanning, and a patch-response process.

**Exit criteria:** isolation/security tests pass; secrets remain ephemeral; failures recover predictably; a real restore has been demonstrated; alerts reach an accountable owner.

## Phase 4 — Free access, usage transparency, and MAX

**Depends on:** Phases 1–3 and provider/merchant approvals.

- [ ] Select a billing provider only after merchant eligibility, supported countries, currencies, taxes, invoices, refunds, and dispute handling are reviewed.
- [ ] Implement signed webhook verification, idempotent event processing, subscription state transitions, cancellation, refund, invoice and failed-payment handling.
- [ ] Enforce subscription entitlements server-side. Remove subscription entitlements and provider-count caps; all supported provider connections are free and unlimited.
- [ ] Implement plan-level usage quotas, concurrency, budget reservation/reconciliation, and spend controls only where provider usage and pricing evidence is complete.
- [ ] Keep unknown or partial provider usage/pricing unavailable—not zero. Do not charge or enforce hard spend caps on unverified estimates.
- [ ] Configure MAX inference with a selected server-side provider/model and budget; verify timeout, bounded response, rate limits, abuse controls, and no-BYOK fallback.
- [ ] Verify free MAX managed inference and monitoring; no checkout until complete.
- [ ] Test billing with provider test mode and signed webhook fixtures; never use live customer payment credentials during tests.

**Exit criteria:** all users receive the same free access; no checkout or payment collection exists; MAX is available when platform-owned inference is configured.

## Phase 5 — Remaining advertised product capabilities

**Depends on:** Phases 1–4 where account, storage, or billing dependencies apply.

- [ ] Workspace invitations with secure expiring tokens, email delivery, role restrictions, acceptance/revocation, and audit events.
- [ ] Private object storage with tenant-bound policies, upload limits, file validation, malware scanning, retention, deletion, and signed access.
- [ ] Document extraction and attachment processing with bounded file types/sizes, safe parsing, and clear failure states.
- [ ] MAX proactive insights, reports, acknowledgements, alert preferences, and monitoring freshness disclosures.
- [ ] Verify the full Orchestrator path: prompt, planning, task DAG, provider calls, shared context, retries, cancellation, verification, and persisted My Builds deliverable.
- [ ] Verify voice input/output, citations, provider failover, and model catalog accuracy.
- [ ] Remove no functionality silently: every currently advertised feature must either pass its acceptance test or be clearly marked unavailable before launch.

**Exit criteria:** every advertised feature has a real, tested, secure backend path and observable success/failure state.

## Phase 6 — Production topology and operations

**Depends on:** Phases 1–5; all costs and providers approved.

- [ ] Configure Vercel projects/environments for frontend and API/services; keep preview, staging, and production isolated.
- [ ] Evaluate Vercel Services/Daemons for the existing Express API and long-running worker. Verify plan availability, Docker build, instance regions, resource sizing, termination grace, networking, and costs before activation.
- [ ] If the selected Vercel plan cannot meet worker requirements, present an alternative compatible managed container runtime for approval; do not silently add another vendor.
- [ ] Provision managed Redis shared by API and worker, private and TLS-authenticated, with noeviction and persistence disabled.
- [ ] Configure Supabase restricted API/worker connection strings and separate migration identity; restrict production network access where supported.
- [ ] Configure environment variables and secrets through provider secret stores. Never commit production values or pull production secrets into untrusted CI.
- [ ] Confirm the Supabase region is suitable for expected users and backend placement. Moving regions requires a separately reviewed data migration; do not recreate the existing project casually.
- [ ] Select/register the approved domain, configure DNS, HTTPS, redirects, SPF/DKIM/DMARC, and domain renewal monitoring.
- [ ] Configure backups, monitoring, alert routing, spend limits, status/incident communications, and rollback procedures.
- [ ] Validate mobile and desktop performance, global edge delivery, API-to-database latency, worker queue latency, and provider-region restrictions.

**Exit criteria:** all services are isolated, secure, monitored, recoverable, and cost-bounded; domain/email deliverability is verified; production configuration is documented.

## Phase 7 — Global release certification and controlled launch

**Depends on:** all previous phases.

- [ ] Full browser E2E on desktop, tablet, and narrow mobile for signup, verification, recovery, provider setup, orchestration, cancellation, My Builds, MAX, billing, invitations, uploads, export, and deletion.
- [ ] Accessibility checks: keyboard, screen reader labels, focus handling, contrast, reduced motion, and error announcements.
- [ ] Load and resilience tests with documented safe limits; no production load test without explicit authorization.
- [ ] Review security scans, SBOM, provider terms, privacy disclosures, subprocessors, retention, cross-border data transfers, and target-jurisdiction legal sign-off.
- [ ] Restore backup in isolation and verify data integrity; document RPO/RTO and rollback.
- [ ] Confirm free-access disclosures and BYOK provider-cost disclosures, support contacts, and service status communications.
- [ ] Present a release evidence report and exact deployment SHA.
- [ ] Obtain explicit approval for any final production migrations, plan upgrades, paid resources, domain registration, and production deployment.
- [ ] Stage, smoke-test, monitor, and promote only the tested release candidate; keep rollback available.

**Exit criteria:** all critical gates have evidence and owners; no known critical/high security issues; paid services are operational; recovery has been rehearsed; explicit launch approval is recorded.

## Approval gates (must remain manual)

1. Any non-zero recurring or usage-based spend.
2. Any new paid provider or billing account.
3. Any domain purchase or transfer.
4. Any production database migration, role/permission change, restore, or project/region migration.
5. Any production deployment or traffic promotion.
6. Any change to provider entitlements, credential retention, RLS, or data deletion semantics.

## Evidence links

- [Global release readiness checklist](GLOBAL-RELEASE-READINESS.md)
- [Migration recovery PR #107](https://github.com/parleenG/K-E-Y/pull/107)
- [GitHub Actions runner investigation #81](https://github.com/parleenG/K-E-Y/issues/81)
- [Production launch readiness issue #42](https://github.com/parleenG/K-E-Y/issues/42)
- [Usage telemetry and spend-control prerequisites #45](https://github.com/parleenG/K-E-Y/issues/45)
- [Vercel plans](https://vercel.com/docs/plans)
- [Vercel Daemons](https://vercel.com/docs/daemons)
- [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
