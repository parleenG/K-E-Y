# API capability and integration audit

This document is a source-level inventory of the K.E.Y. backend at the current development baseline. It supersedes the original Gemini-snapshot checklist below: a frontend reference to an API path is not proof that the path exists, and an old reference path is not necessarily the current API contract.

## Implemented API surface

All authenticated resources use the custom K.E.Y. session cookie and workspace/user-scoped database context. Provider credentials are not accepted through browser-supplied `x-byok-key` headers.

| Area | Implemented routes | Current capability |
|---|---|---|
| Health | `GET /api/health`, `GET /api/v1/health` | Process and credential-broker status; database configuration is reported, not a full database readiness probe. |
| Authentication | `POST /api/v1/auth/register`, `POST /login`, `GET /me`, `POST /logout` | Password-based registration/login, server-side age gate, hashed session tokens, workspace membership loading, logout/revocation. |
| Account consent | `POST /api/v1/account/consents` | Records the required terms/privacy bundle and optional marketing preference. |
| Chat history | `GET /api/v1/chat-sessions`, `POST /`, `PATCH /:id`, `DELETE /:id` | Workspace-scoped session metadata persistence. |
| Provider connections | `GET /api/v1/providers`, `POST /`, `POST /:id/reconnect`, `POST /:id/disable`, `POST /:id/enable`, `DELETE /:id`, `POST /:id/validate`, `POST /:id/session/renew`, `GET /:id/models`, `POST /:id/chat` | BYOK connection metadata, volatile credential sessions, connection validation, model discovery, and authenticated direct chat. |
| Orchestration | `GET /api/v1/runs`, `POST /`, `GET /:id`, `POST /:id/cancel`, `GET /:id/events` | Persisted runs/tasks, task graph execution through the separate worker, cancellation, event streaming, and run history. |
| Usage intelligence | `GET /api/v1/usage-events` | Workspace-scoped provider attempt usage, model attribution, token coverage, latency, and pricing metadata where reported/known. |
| Workspace | `GET/POST /api/v1/workspace/projects`, `PATCH /projects/:id`; `GET/POST /agents`, `PATCH /agents/:id`; `GET/POST /memory`, `PATCH/DELETE /memory/:id` | Projects, specialist configuration, and project memory. |
| My Builds | `GET /api/v1/builds`, `POST /`, `GET /:id`, `POST /:id/versions`, `POST /:id/restore`, `DELETE /:id` | Workspace-scoped artifacts, version history, source-run provenance, restore-as-new-version, archive, and idempotent publish/recovery work in the current PR stack. |
| MAX companion | `GET /api/v1/max/subscription`, `POST /checkout`; `POST /api/v1/max/chat`; `GET /api/v1/max/index`, `POST /scan`; `GET/PUT /api/v1/max/monitoring` | Separate companion chat, subscription metadata/checkout handoff, workspace indexing, and scheduled monitoring. MAX is not the orchestration worker. |
| Voice | `POST /api/v1/voice/speech`, `POST /transcriptions` | Authenticated, bounded speech and transcription service proxies. |

The API returns structured `501 NOT_IMPLEMENTED` for unknown `/api` routes rather than pretending an unavailable capability succeeded.

## Not yet implemented or not release-ready

- **Email identity workflows:** email verification, password reset delivery, one-time email codes, and two-factor authentication are not implemented in the current auth router. Registration/login must not be described as email-verified.
- **Account self-service:** account profile retrieval/update, complete user data export, account deletion, and session/device management UI are not implemented as a complete workflow.
- **Workspace collaboration:** invitation creation/acceptance, role management UI, and member administration are not implemented as a complete workflow.
- **Billing:** K.E.Y. plan checkout, recurring subscriptions, invoices, refunds, webhook reconciliation, and entitlement enforcement are not implemented. MAX subscription checkout metadata is a separate feature and is not K.E.Y. billing.
- **Legal content delivery:** there is no current `GET /api/v1/legal` document endpoint. Consent capture exists, but published Terms and Privacy versions, localization, and jurisdiction-specific policy delivery remain release work.
- **Metrics/operations:** there is no general `GET /api/v1/metrics` product endpoint or complete operator dashboard. Provider usage records are not a substitute for operational monitoring.
- **Production operations:** hosting, production database/broker provisioning, email delivery, object storage, backups/restore drills, incident response, abuse operations, load testing, deployment automation, and public support processes still require completion and verification.

Legacy Gemini UI paths such as `POST /api/validate-key` and `POST /api/proxy/chat` are not the supported integration contract. The current secure path is the authenticated `/api/v1/providers` connection flow and its connection-scoped validation/chat routes.

## Security and trust controls already present

1. Passwords are stored as scrypt hashes; session cookies are HttpOnly, SameSite=Lax, and Secure in production. Session tokens are stored as hashes.
2. The registration route enforces the currently declared 18+ policy on the server. This is a product policy that requires legal review before launch in each target jurisdiction.
3. Provider secrets are held in a volatile shared credential broker; database rows store connection metadata rather than raw provider keys.
4. API and worker use separate restricted PostgreSQL roles. The worker assumes the `key_worker` role; runtime roles must not be superusers or bypass RLS.
5. Provider endpoints are allowlisted; custom endpoints must pass the configured provider validation rules. Provider credentials are never accepted in the legacy `x-byok-key` header.
6. Runs, tasks, provider connections, memories, builds, and usage records are workspace-scoped. Authorization must remain server-side.
7. Task inputs are bounded; task cancellation, queue leases, retries, usage-attempt idempotency, and verification ownership have regression coverage in the development branch. Provider response-body limits are being developed in separate PRs #84/#85 and are not yet included in this branch.
8. The product distinguishes verified, structurally checked, inconclusive, unavailable, and unverified outcomes. It must not fabricate provider health, token usage, cost, verification, or saved artifacts.

## Engineering sequence

1. Finish the core orchestration and deliverable lifecycle: idempotent task/run operations, safe retry/fallback, cancellation, context provenance, independent verification, and My Builds recovery.
2. Complete provider routing evidence and conservative budget controls without treating unknown prices as free or claiming hard limits before preflight enforcement exists.
3. Complete account security workflows and user-controlled data export/deletion with tested authorization and retention behavior.
4. Complete workspace collaboration and invitations with least-privilege role transitions.
5. Design K.E.Y. billing only after entitlement and webhook security are specified; keep MAX subscription behavior separate.
6. Complete privacy/legal delivery, operational monitoring, backups, load/security testing, and deployment automation before public launch.

## Validation status

The current development stack contains authored regression tests, but the user has explicitly deferred running the full test/build suite until feature development is complete. Do not describe the application or this inventory as fully validated until relevant CI and user-run validation pass. No production migrations, provider calls, billing actions, or deployments are authorized by this document.
