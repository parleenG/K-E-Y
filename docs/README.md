# K.E.Y. engineering documentation

This directory contains the maintained engineering handover for developers joining the K.E.Y. project.

## Start here

1. [Developer handbook](DEVELOPER-HANDBOOK.md) — install, configure, run, test, branch workflow and local troubleshooting.
2. [System file map](FILE-MAP.md) — where the major frontend, backend, test, and database responsibilities live.
3. [Frontend architecture](FRONTEND-ARCHITECTURE.md) — application shell, screens, component boundaries, styles, state, and frontend tests.
4. [Backend architecture](BACKEND-ARCHITECTURE.md) — Express startup, route groups, database access, orchestration, worker lifecycle, and backend tests.
5. [Security and operations](SECURITY-AND-OPERATIONS.md) — BYOK lifecycle, process-memory limits, auth/tenant boundaries, deployment constraints, and operational runbooks.

## Product implementation

- [Non-authentication product roadmap](KEY-NON-AUTH-PRODUCT-ROADMAP.md) — audited product gaps and phased implementation priorities, excluding identity/authentication work.

## Existing reference documents

- [Provider credential sessions](PROVIDER-CREDENTIAL-SESSIONS.md) — BYOK session lifecycle and reconnect behavior.
- [Worker deployment](WORKER-DEPLOYMENT.md) — worker database role, queue processing, quotas, and process-local rate limiting.
- [API integration audit](API-INTEGRATION-AUDIT.md) — mounted API routes and unsupported UI integrations.
- [Engineering inventory](ENGINEERING-INVENTORY.md) — broader feature inventory and historical design/audit notes. Where older notes conflict with the current architecture guides above, use the current guides and the source code.
- [Global release readiness](GLOBAL-RELEASE-READINESS.md) — production launch gates and unresolved operational decisions.
- [Full application audit — 15 December 2026](KEY-FULL-APPLICATION-AUDIT-2026-12-15.md) — provider-key root cause, Gemini status, theme, workspace lifecycle fixes, and remaining release blockers.
- [Production readiness audit — 15 December 2026](KEY-PRODUCTION-READINESS-AUDIT-2026-12-15.md) — database privilege hardening, account-scoped snapshots, API lifecycle, MAX isolation, and exact release gates.
- [Termux local preview](TERMUX-LOCAL-PREVIEW.md) — Android development setup.

## Documentation rules

- Treat source code and tests as the final authority when documentation and implementation disagree.
- Update the relevant architecture guide and file map in the same pull request as material structural changes.
- Label capabilities as implemented, partial, or not implemented. Do not document a UI placeholder as a working backend feature.
- Never put secrets, real API keys, populated environment files, customer data, or private production URLs in documentation.
- Include the test command and the evidence actually run when documenting a behavior change.

Last reviewed: 2026-12-15.
