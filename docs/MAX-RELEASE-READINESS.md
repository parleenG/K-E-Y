# MAX release readiness

This document separates product code readiness from external-service activation. MAX development is not considered release-complete merely because its UI is present.

## Product capabilities

- [x] Built-in MAX companion, guided navigation, settings, voice input/output support and conversational interface.
- [x] Independent MAX Free / MAX Pro entitlement model, separate from K.E.Y. workspace plans.
- [x] Read-only workspace metadata index with member isolation and bounded source sizes.
- [x] Evidence-backed token usage reports, Watchtower findings and workspace analysis.
- [x] Opt-in scheduled monitoring with leases, retries, MAX Pro entitlement checks and metadata-only findings.
- [ ] Workspace-aware MAX Pro conversation context — PR #73 must pass exact-head CI and merge.
- [ ] Remove unapproved MAX Pro price defaults and keep checkout unavailable — PR #74 must pass exact-head CI and merge.
- [ ] Complete worker read permissions while retaining forced member-scoped RLS — PR #75 must pass exact-head CI and merge.
- [ ] Expose index freshness and bounded coverage in monitoring — PR #76 must pass exact-head CI and merge.
- [ ] Persist in-app alert preferences and exact-report acknowledgement — PR #77 must pass exact-head CI and merge.

The above PRs are separate review units. Do not merge them until required CI has actually executed and passed on each exact head.

## External activation gates

These are intentionally not part of the current development milestone:

1. **Managed MAX inference:** select the platform-owned provider and model; approve a spend ceiling; configure HTTPS endpoint and server-only secret; review provider data-processing terms and user disclosure. Until then, general managed reasoning remains unavailable and MAX must not fall back to customer BYOK credentials.
2. **MAX payments:** approve price/currency and cancellation/refund policy; choose a payment provider; implement verified webhook handling, idempotency, entitlement reconciliation and checkout testing. No price is approved and no payment is active.
3. **External notifications:** email, browser push and mobile push require separate provider selection, consent/preferences, delivery retries and unsubscribe controls. Current alert preference is an in-app report indicator only.
4. **Database rollout:** migrations 026 and 027 are not applied to the live database. Apply only after PR review, CI and explicit production migration approval.
5. **Production rollout:** configure secrets in the hosting secret manager, verify HTTPS/CORS/session settings, run migration and role smoke tests, verify worker health, then run member-isolation and end-to-end MAX acceptance checks.

## Release acceptance

- CI passes on the exact merge commits, including backend tests, migration application against PostgreSQL, frontend build and full test suite.
- Every MAX Pro read remains authenticated and member/workspace scoped; worker grants remain read-only and forced RLS remains enabled.
- No prompt, chat content, task instructions, provider credentials or generated source enters workspace metadata indexing or monitoring reports.
- Every monitoring finding is backed by observed records and a stated time window; no synthetic events, invented quotas, inferred reset dates, or unsupported cost claims.
- Acknowledgement applies only to the exact report hash displayed. If a newer report is written, the previous acknowledgement cannot mark it reviewed.
- Alert muting affects only the in-app alert indicator; it does not stop monitoring or erase findings.
- Managed inference, payment and external notification activation are each separately approved and verified.

## Current status

MAX product code is still in the review-and-validation stage. The current Actions workflow has been failing before job steps are available, so application tests and builds have not been validated by CI for the latest changes. No live migrations, production deployment, managed inference spend or payment activation have been performed.
