# K.E.Y. backend architecture

## Stack and startup

- Node.js ES modules and Express 4.
- PostgreSQL accessed through `pg` and request-scoped database helpers.
- Root backend workspace: `backend/`.
- Server entry point: `backend/src/server.js`.
- Environment loading/validation: `backend/src/config/env.js`.
- Database pool/context: `backend/src/db/pool.js`.
- Database connection/SSL options: `backend/src/db/connection-options.js`.
- Migration runner: `backend/src/db/migrate.js`.

The server creates the process-local credential broker and rate limiter, configures security headers/CORS/request IDs, mounts API routers, exposes health checks, and starts the task worker inside the API process when `KEY_WORKER_DATABASE_URL` is configured.

## Mounted API route groups

| Prefix | Router source | Responsibility |
| --- | --- | --- |
| `/api/v1/auth` | `backend/src/routes/auth.js` | Registration, sign-in, session inspection/revocation and authentication middleware. |
| `/api/v1/chat-sessions` | `backend/src/routes/chat-sessions.js` | Persisted chat-session metadata associated with workspace runs; not a general MAX message-stream service. |
| `/api/v1/account` | `backend/src/routes/account.js` | Account profile, legal consent, export and deletion operations. |
| `/api/v1/providers` | `backend/src/routes/providers.js` | Workspace-scoped provider connection metadata, credential validation, model discovery, session renewal and disconnect. |
| `/api/v1/runs` | `backend/src/routes/runs.js` | Persisted run creation/status, task/run state, cancellation and event streaming. |
| `/api/v1/usage-events` | `backend/src/routes/usage-events.js` | Workspace-scoped provider usage history. |
| `/api/v1/builds` | `backend/src/routes/builds.js` | Versioned build artifacts and project source files. |
| `/api/v1/workspace` | `backend/src/routes/workspace.js` | Projects, agents and project-scoped memory. |
| `/api/v1/voice` | `backend/src/routes/voice.js` | Authenticated, bounded proxy operations for configured voice services. |
| `/api/v1/max/chat` | `backend/src/routes/max-chat.js` | Authenticated managed MAX conversation endpoint. |

Unknown `/api/*` routes return a structured `501 NOT_IMPLEMENTED`. The mounted route list is defined by `server.js`; do not assume a UI reference means a backend endpoint exists.

## Database and tenant isolation

- `backend/src/db/pool.js` owns the shared pool, transaction wrappers, authenticated user/workspace context and database health check.
- Workspace-scoped handlers must use the request's authenticated user and a server-verified workspace membership. A client-supplied workspace ID is not proof of access.
- PostgreSQL row-level security is a second boundary, not a replacement for route-level authorization.
- Keep API runtime, worker runtime, and migration identities separate. Do not use the migration owner or a superuser for normal application traffic.
- Migrations are applied through the repository migration runner; review SQL and the live migration ledger before applying any change to a shared/production database.

## Provider credentials and BYOK

- `backend/src/security/credential-broker.js` stores credentials in a process-local in-memory Map.
- `backend/src/routes/providers.js` authenticates the user, validates provider input and manages metadata/session lifecycle.
- Run/task rows carry provider connection IDs and model selections, not raw API keys.
- `backend/src/workers/provider-task-executor.js` resolves the credential through the broker at execution time.
- There is no Redis or database-vault fallback. See [provider credential sessions](PROVIDER-CREDENTIAL-SESSIONS.md) and [security and operations](SECURITY-AND-OPERATIONS.md).

## Orchestration worker

Worker modules are under `backend/src/workers/`:

- `worker.js` builds the dedicated worker database pool, applies the `key_worker` role, shares the API's credential broker, and owns queue candidate lease/release operations.
- `task-worker.js` runs the bounded polling/concurrency loop and task lifecycle.
- `provider-task-executor.js` executes provider-backed tasks and records usage.
- `provider-usage-ledger.js` and `provider-usage-pricing.js` handle usage accounting/pricing.
- `verification.js` records real verification results; a completed run is not automatically verified.

The worker runs in the same Node process as the API because the BYOK Map is process-local. It uses a separate database login and role. Do not launch a separate worker process or horizontally scale API instances without an approved credential-sharing design.

## Security middleware and operational behavior

- `backend/src/security/origin-policy.js`: development and production origin policy.
- `backend/src/security/process-rate-limiter.js`: bounded process-local request limits backed by broker memory.
- `backend/src/security/credential-broker.js`: provider session TTL, capacity and rate-limit counters.
- `backend/src/server.js`: Helmet, CORS, request IDs, body size limit, rejection of the legacy `x-byok-key` header and sanitized server errors.

Health endpoints:
- `GET /api/health`: lightweight process health.
- `GET /api/v1/health`: database readiness plus credential-store and worker status.

A successful health response does not prove provider credentials are valid or every external integration is configured.

## Backend tests and validation

Tests live in `backend/test/` and use Node's built-in test runner. Relevant suites cover credential session TTL/capacity, health/readiness, origin policy, process rate limiting, authentication, providers, database context, run/task behavior and worker execution.

```sh
npm run test --workspace=backend
npm run check --workspace=backend
```

For integration/database tests, configure a disposable test database and the required roles. Tests that require unavailable database roles may be skipped; record those skips rather than describing the entire database integration surface as verified.
