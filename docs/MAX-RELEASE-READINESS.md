# MAX release readiness

This document tracks the integrated MAX release candidate. Product-code completion, test verification and external-service activation are separate gates.

## Integrated product capabilities

- [x] Built-in MAX companion, guided navigation, settings, voice input/output support and conversational interface.
- [x] Independent MAX Free / MAX Pro entitlement model, separate from K.E.Y. workspace plans.
- [x] Read-only, member-scoped workspace metadata index with bounded source sizes.
- [x] Evidence-backed token usage reports, Watchtower findings and workspace analysis.
- [x] Opt-in scheduled monitoring with leases, retries, MAX Pro entitlement checks and metadata-only findings.
- [x] MAX Pro workspace-aware conversation context, explicitly opt-in and limited to allowlisted metadata.
- [x] Worker read permissions and self-membership RLS policy; queue/report writes are column-scoped.
- [x] Index freshness and bounded-coverage disclosures, persistent in-app alert preferences and exact-report acknowledgement.
- [x] Remove unapproved MAX Pro price defaults; checkout fails closed unless a valid price, currency and billing adapter are configured.
- [x] Deterministic offline guidance when managed MAX inference is unavailable; no fallback to customer BYOK credentials.

The integration branch consolidates the implementation from PRs #73, #75 and #77. Do not merge those source PRs separately while this consolidated candidate is under review. PRs #76 and #82 remain superseded by the changes already incorporated into PR #77.

## Verification still required

- [ ] Run the full backend test suite and PostgreSQL migration/role integration tests on the exact candidate head.
- [ ] Run frontend contract tests, lint and production build on the exact candidate head.
- [ ] Review the final diff and verify the worker's effective column privileges and forced RLS against a disposable test database.
- [ ] Complete authenticated member-isolation and end-to-end MAX acceptance tests.
- [ ] Confirm all MAX migrations are applied to the intended production schema only after explicit approval.

GitHub Actions on the source branches have failed before job steps were initialized. The available job records contain no step results, and no successful test/build result is claimed for this candidate. The local execution environment currently has no dependency cache or package-registry network access, so it cannot independently run the dependency-based suites.

## External activation gates

1. **Managed MAX inference:** select the platform-owned provider and model; approve a spend ceiling; configure an HTTPS endpoint and server-only secret; review provider data-processing terms and user disclosure. Until then, general managed reasoning remains unavailable and MAX must not fall back to customer BYOK credentials.
2. **MAX payments:** approve price/currency and cancellation/refund policy; choose a payment provider; implement verified webhook handling, idempotency, entitlement reconciliation and checkout testing. No price is approved and no payment is active.
3. **External notifications:** email, browser push and mobile push require separate provider selection, consent/preferences, delivery retries and unsubscribe controls. Current alert preference is an in-app report indicator only.
4. **Database rollout:** the connected Supabase database currently lacks the MAX tables from migrations 023–025, as well as the new changes in migrations 026–027. Apply the complete ordered migration set only after review, successful test validation and explicit production migration approval. Do not apply 026/027 in isolation.
5. **Production rollout:** configure secrets in the hosting secret manager, verify HTTPS/CORS/session settings, run migration and role smoke tests, verify worker health, then run member-isolation and end-to-end MAX acceptance checks.

## Release acceptance

- CI passes on the exact merge commit, including backend tests, migration application against PostgreSQL, frontend build and full test suite.
- Every MAX Pro read remains authenticated and member/workspace scoped; workspace metadata sources remain read-only to the worker, queue/report writes are column-scoped, and forced RLS remains enabled.
- Worker membership lookup can see only its own active membership in the exact transaction workspace; queue access cannot read report payloads, alert preferences or acknowledgements.
- No prompt, chat content, task instructions, provider credentials or generated source enters workspace metadata indexing or monitoring reports.
- Every monitoring finding is backed by observed records and a stated time window; no synthetic events, invented quotas, inferred reset dates, or unsupported cost claims.
- Acknowledgement applies only to the exact report hash displayed. If a newer report is written, the previous acknowledgement cannot mark it reviewed.
- Alert muting affects only the in-app alert indicator; it does not stop monitoring or erase findings.
- MAX Pro checkout remains unavailable until a reviewed price, currency, provider and verified webhook lifecycle are configured.
- Managed inference, payment and external notification activation are each separately approved and verified.

## Current status

The MAX implementation from PRs #73, #75 and #77 is consolidated on the integration branch. Static integration checks confirm the workspace-context UI, offline guidance, managed-service status, monitoring preferences, exact-report acknowledgement and fail-closed pricing are present. Full tests/builds have not yet been verified on the candidate head. No live migrations, production deployment, managed inference spend or payment activation have been performed.
