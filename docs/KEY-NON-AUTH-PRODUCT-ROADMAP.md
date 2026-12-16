# K.E.Y. non-authentication product implementation roadmap

Audit basis: current repository state on `fix/key-production-hardening-audit`, cross-checked against the mounted API routes and engineering inventory. This document deliberately excludes sign-in, registration, sessions, password recovery, MFA, and other identity work.

## Product foundations already present

- Responsive workspace shell and navigation.
- Workspace-scoped projects, agents, and project memory.
- BYOK provider connection, validation, model discovery, renewal, and disconnect.
- Persisted orchestration runs and task DAGs, worker leases, bounded concurrency, retry scheduling, cancellation, per-run event streaming, final synthesis, and explicit verification states.
- My Builds with versioned artifacts, source files, bounded HTML preview, restore, and ZIP export.
- Run history and provider usage history/CSV export.
- Optional voice/dictation proxy integration.

## Implementation backlog

| Priority | Product area | Current state | Required implementation |
| --- | --- | --- | --- |
| P0 | Global feedback and notifications | Implemented in `feat/non-auth-product-foundation`: the global provider is mounted, notification count/lifetimes are bounded, messages are normalised, dismissal is keyboard accessible, and status/error announcements have semantic roles. | Run frontend tests/lint/build and verify success, warning, error, persistent, and mobile viewport behavior. |
| P0 | Run lifecycle UX | Persisted runs, task progress, cancellation, retry, and per-run event streams exist. | Verify reconnect/recovery after refresh, show clear queued/running/retrying/cancelled/failed/verification states, and never infer completion from client state. |
| P0 | Build reliability | Versioned build artifacts, previews, restore, and ZIP export exist. | Add regression coverage for large/invalid artifacts, safe preview boundaries, restore conflicts, and export failures. |
| P1 | Human-in-the-loop execution | Pause and approval flows are not implemented and are not exposed as controls. | Design persisted approval records, task pause/resume transitions, approval expiry, audit events, and UI confirmation before exposing controls. |
| P1 | File and document pipeline | Objective attachment inputs exist; general secure upload, object storage, PDF/document extraction, and retrieval are absent. | Add tenant-scoped upload intents, strict size/type validation, private object storage, malware scanning, extraction, bounded chunking, deletion/export integration, and source citations. |
| P1 | Workspace collaboration | Projects and agents are implemented; invitation endpoints and email delivery are not mounted. | Add invitation lifecycle, role validation, expiry/revocation, email delivery provider, idempotency, and membership audit events. Do not ship UI success states before the API exists. |
| P1 | Model and agent preferences | Provider/model discovery and agent assignment preferences exist; some preference changes remain browser-local. | Persist workspace-scoped model selections, routing preferences, and agent defaults through validated API contracts with conflict-safe updates. |
| P1 | Conversation continuity | Run/chat-session metadata and project memory exist; a general conversation memory and document retrieval/indexing pipeline are absent. | Define explicit user-controlled memory scopes, provenance, retention, deletion, retrieval evaluation, and bounded context assembly. Keep project memory separate from account-wide memory. |
| P2 | Observability | Request IDs, safe structured errors, health checks, usage ledger, and worker event states exist. | Add production metrics, centralised logs, dashboards, alert thresholds, queue-age visibility, provider failure rates, and privacy-safe retention. |
| P2 | Integrations and tool execution | Provider and agent runtimes exist, but no complete user-approved general tool registry is established by the current audit. | Specify connector permissions, per-workspace scopes, approval gates, execution timeouts, output limits, and audit logs before exposing a general plugin/MCP marketplace. |
| P2 | MAX companion | MAX source is isolated under `max/` and is not mounted in active K.E.Y. | Keep it clearly unavailable in K.E.Y until its separate inference service, privacy/cost controls, API contract, and end-to-end tests are ready. Do not silently route MAX through BYOK. |
| P2 | Mobile and accessibility QA | Responsive layouts and reduced-motion defaults exist; real-browser Android/desktop QA is outstanding. | Test narrow Android widths, keyboard navigation, focus restoration, screen readers, reduced motion, touch targets, and overflow on actual browsers. |

## Product decisions and guardrails

- K.E.Y remains free; paid tiers, checkout, payment collection, and provider-count quotas are out of active scope.
- Provider credentials remain in volatile server-side sessions only. Never put keys in browser storage, database rows, URLs, logs, telemetry, or generated build files.
- Workspace data and files must be tenant-scoped and protected by server-side membership checks and database RLS.
- Do not add UI controls for backend capabilities that do not exist.
- Do not claim that a run, verification, upload, invitation, notification delivery, or tool execution succeeded without server evidence.
- Preserve existing projects, run history, build artifacts, provider sessions, and database migrations. No destructive reset or schema rewrite as a shortcut.

## Delivery sequence

1. Complete and validate P0 notification and run/build reliability work.
2. Specify and implement the human-approval state machine and tests.
3. Implement secure file intake and retrieval end to end.
4. Persist workspace preferences and implement collaboration workflows.
5. Add explicit conversation memory controls and retrieval evaluation.
6. Add operational metrics/alerts and complete device/browser QA.
7. Reassess MAX and general tool execution only after their service and permission boundaries are ready.

Every phase should land in a separate reviewable PR with tests, migration notes where applicable, and an explicit list of behaviors that remain unavailable.
