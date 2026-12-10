# Frontend API integration audit

Based on the Gemini source snapshot at `source/gemini-frontend-source.txt`. Frontend references do not prove corresponding server routes exist.

## Referenced API areas
- Provider validation/chat proxy: `POST /api/validate-key`, `POST /api/proxy/chat`.
- Legal/consent: `GET /api/v1/legal`, `POST /api/v1/account/consents`.
- Billing: plans, status, checkout, cancellation, invoice refund under `/api/v1/billing`.
- Metrics: `GET /api/v1/metrics`.
- Workspace invitations under `/api/v1/workspaces/:workspaceId/invitations`.
- Account/export: `GET /api/v1/account`, `GET /api/v1/account/export`.
- Authentication: email sign-in/sign-up, password reset, OTP, two-factor enable, sign-out.
- Session/orchestration: `GET /api/v1/me`, `GET /api/v1/runs`, run cancellation.

## Current implementation
Implemented: `GET /api/health`, `GET /api/v1/health`.
Not implemented: authentication, account, billing, provider, chat proxy, metrics, workspace, orchestration, persistence, migrations, queues, object storage, email, payment integration, production observability.

Unknown API routes return structured `501 NOT_IMPLEMENTED`. The server must never pretend an operation succeeded.

## Security findings
1. The UI stores workspace, project, session, provider, run, and memory-related state in browser local storage. Browser storage is user-controlled and exposed to same-origin script execution; it is not a secure multi-user database.
2. The UI AES-GCM vault persists encryption key material in local storage. Keeping the decryption key beside ciphertext weakens protection substantially. Replace with a server-side encrypted secret vault or carefully designed user-held key model.
3. The UI sends decrypted BYOK credentials in the `x-byok-key` HTTP header to key-validation and chat-proxy endpoints. The API must require HTTPS outside local development, redact this header from all logs/traces/errors, avoid persisting it, and never return it to clients.
4. Provider credentials must never appear in logs, analytics, URLs, error messages, or client-readable server responses.
5. Every project, run, memory, provider, and billing resource needs server-side tenant/workspace authorization.
6. Billing, exports, account deletion, invitations, and credential changes need authorization, audit trails, idempotency where appropriate, and abuse protection.
7. Age/consent requirements must be defined for target markets and enforced server-side where applicable; frontend-only gates are not access control.

## Next engineering sequence
1. Reproducible frontend builds and responsive UI checks.
2. Typed API contracts and PostgreSQL schema/migrations.
3. Identity, sessions, workspace tenancy, authorization, audit logging.
4. Provider connections and secure BYOK secret handling.
5. Orchestration runs, task DAGs, worker adapters, event streaming, retries, evidence-based verification.
6. Scoped memory/context and retention controls.
7. Billing after entitlement and webhook security design.
8. Integration/security/load tests, backups, monitoring, deployment automation.
