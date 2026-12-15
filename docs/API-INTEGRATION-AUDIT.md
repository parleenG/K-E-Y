# API integration audit

This file previously described an older Gemini-source snapshot and is superseded by the code-based audit in [ENGINEERING-INVENTORY.md](ENGINEERING-INVENTORY.md). Its earlier statement that only health routes existed is no longer current.

## Routes mounted by the current API

- `/api/v1/auth`: password registration/sign-in, session inspection/revocation, and account authentication flows.
- `/api/v1/account`: account, consent, export, and deletion operations.
- `/api/v1/providers`: workspace-scoped provider connection, validation, model discovery, renewal, and deletion. Provider credentials are submitted through authenticated routes and held in API-process memory; the server rejects `x-byok-key`.
- `/api/v1/runs`: persisted orchestration runs, cancellation, event streaming, and run status.
- `/api/v1/chat-sessions`: persistent chat-session metadata associated with workspace runs. This is not a separate MAX message or token-streaming chat service.
- `/api/v1/workspace`: projects, agents, and scoped project memory.
- `/api/v1/builds`: versioned workspace build artifacts and source files.
- `/api/v1/usage-events`: scoped provider usage history.
- `/api/v1/voice`: authenticated, bounded proxy operations for configured voice sidecars.
- `/api/health` and `/api/v1/health`: process and live database readiness.

Unknown API paths return a structured `501 NOT_IMPLEMENTED` response. This does not establish that external services are configured or operational.

## UI references without a mounted implementation

Billing/Stripe, invitations and email delivery, general `/api/v1/metrics`, and general document upload/storage are referenced by parts of the UI or historical source snapshots, but no corresponding route is mounted in `backend/src/server.js`. Those controls must continue to surface unavailable behavior instead of claiming success.

## Security and operations status

- Workspace resources use authenticated request context and PostgreSQL RLS; server-side membership checks are required even when a workspace identifier comes from the browser.
- Provider keys must remain out of frontend storage, logs, URLs, and responses. The credential store must remain process-local and non-persistent. Multi-instance deployment is blocked pending a secure sharing design.
- Browser localStorage is user-controlled and is used for signed-out/local workspace state. It is not an authorization boundary or a substitute for server persistence.
- Production database, broker, provider credentials, billing, email, backups, monitoring, and deployment infrastructure were not verified in this audit. See the current inventory for blockers and subsystem tests.
