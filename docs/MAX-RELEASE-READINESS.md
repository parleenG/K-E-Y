# MAX release readiness

This document separates product-code readiness from external-service activation. MAX is not release-complete merely because its UI is present.

## Product capabilities

- [x] Built-in MAX companion, guided navigation, settings, voice input/output support and conversational interface.
- [x] Independent MAX Free / MAX Pro entitlement model, separate from K.E.Y. workspace plans.
- [x] Read-only workspace metadata index with member isolation and bounded source sizes.
- [x] Evidence-backed token usage reports, Watchtower findings and workspace analysis.
- [x] Opt-in scheduled monitoring with leases, retries, MAX Pro entitlement checks and metadata-only findings.
- [ ] Workspace-aware MAX Pro conversation context — PR #73 requires exact-head CI and review.
- [ ] Remove unapproved MAX Pro price defaults and keep checkout unavailable — now included in PR #77.
- [ ] Complete worker read permissions and narrow worker membership visibility while retaining forced RLS — PR #75 requires exact-head CI and review.
- [ ] Expose index freshness, bounded coverage, persistent in-app alert preferences and exact-report acknowledgement — included together in PR #77.

## Review and merge order

1. Review and merge PR #75 first; it adds the missing worker read grants and a dedicated self-membership RLS policy.
2. Merge PR #73 after its exact-head CI passes; it also updates the MAX companion shell.
3. Merge PR #77 last, after PR #75 and PR #73. It contains the monitoring freshness changes previously in PR #76, the alert/acknowledgement work, and the price-safety changes previously in PR #82.
4. PRs #76 and #82 are superseded by the corresponding changes now included in PR #77; do not merge them separately.

No PR should be merged while its required CI has not actually executed and passed.

## External activation gates

These are intentionally outside the current code-development milestone:

1. **Managed MAX inference:** select the platform-owned provider and model; approve a spend ceiling; configure an HTTPS endpoint and server-only secret; review provider data-processing terms and user disclosure. Until then, general managed reasoning remains unavailable and MAX must not fall back to customer BYOK credentials.
2. **MAX payments:** approve price/currency and cancellation/refund policy; choose a payment provider; implement verified webhook handling, idempotency, entitlement reconciliation and checkout testing. No price is approved and no payment is active.
3. **External notifications:** email, browser push and mobile push require separate provider selection, consent/preferences, delivery retries and unsubscribe controls. Current alert preference is an in-app report indicator only.
4. **Database rollout:** migrations 026 and 027 are not applied to the live database. Apply only after PR review, exact-head CI and explicit production migration approval.
5. **Production rollout:** configure secrets in the hosting secret manager, verify HTTPS/CORS/session settings, run migration and role smoke tests, verify worker health, then run member-isolation and end-to-end MAX acceptance checks.

## Release acceptance

- CI passes on the exact merge commits, including backend tests, migration application against PostgreSQL, frontend build and full test suite.
- Every MAX Pro read remains authenticated and member/workspace scoped; workspace metadata sources remain read-only to the worker, queue/report writes are column-scoped, and forced RLS remains enabled.
- Worker membership lookup can see only its own active membership in the exact transaction workspace; queue access cannot read report payloads, alert preferences or acknowledgements.
- No prompt, chat content, task instructions, provider credentials or generated source enters workspace metadata indexing or monitoring reports.
- Every monitoring finding is backed by observed records and a stated time window; no synthetic events, invented quotas, inferred reset dates, or unsupported cost claims.
- Acknowledgement applies only to the exact report hash displayed. If a newer report is written, the previous acknowledgement cannot mark it reviewed.
- Alert muting affects only the in-app alert indicator; it does not stop monitoring or erase findings.
- MAX Pro checkout remains unavailable until a reviewed price, currency, provider and verified webhook lifecycle are configured.
- Managed inference, payment and external notification activation are each separately approved and verified.

## Current status

MAX product code remains in review and validation. GitHub Actions jobs have been failing before step initialization, so application tests and builds have not been validated by CI on the latest changes. No live migrations, production deployment, managed inference spend or payment activation have been performed.
