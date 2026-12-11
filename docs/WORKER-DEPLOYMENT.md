# KEY background worker

The API and task worker are separate processes. The API writes a run and its queue row in the same workspace-scoped transaction. A worker leases queue rows with `FOR UPDATE SKIP LOCKED`, then processes tasks inside a verified workspace transaction.

## Database roles

Migration `008_worker_queue.sql` creates the non-login `key_worker` role and grants only queue access plus the table permissions needed for workspace-scoped task execution. Migration `009_worker_permissions_and_leases.sql` adds provider-connection read access and task leases.

Provision a dedicated login through the database administrator (do not use the migration owner or a superuser as the worker login):

```sql
CREATE ROLE key_worker_login LOGIN PASSWORD 'use-a-generated-secret';
GRANT key_worker TO key_worker_login;
```

The worker sets `ROLE key_worker` on each connection. Store the login URL as `KEY_WORKER_DATABASE_URL`. Do not reuse the API database login. The worker role can read queue metadata across workspaces, but task, run, membership and provider-connection metadata reads are still constrained by the transaction's user/workspace context and row-level security. Provider API keys are retrieved only from the shared volatile credential broker, never from PostgreSQL.

The API runtime role needs permission to enqueue a run. If it is not the table owner and is not named `key_app_runtime`, grant it explicitly:

```sql
GRANT INSERT ON run_queue TO your_api_runtime_role;
```

Migrations that create the role require a database migration identity with CREATEROLE permission. Keep that identity separate from both runtime processes.

## Worker process

Run the API as usual, and deploy a second process from the same backend image:

```sh
npm run worker
```

Required environment:
- `KEY_WORKER_DATABASE_URL`: dedicated login that is a member of `key_worker`.
- `KEY_CREDENTIAL_REDIS_URL`: same private volatile Redis-compatible broker used by the API. Production must use rediss:// with TLS and authentication.
- `DATABASE_SSL=true` in production.

Redis must be configured with RDB snapshots disabled (save empty), AOF disabled, and maxmemory-policy noeviction. The application checks these settings before credential access. The broker stores credentials only in volatile memory; a broker restart clears sessions and users reconnect. Never configure snapshots, AOF or persistent backups for this Redis instance.

Optional:
- `KEY_WORKER_POOL_MAX` (default 5)
- `KEY_WORKER_POLL_MS` (default 1000)
- `KEY_WORKER_CONCURRENCY` (default 2; global worker-process concurrency, capped at 8)

Scale by running multiple worker instances. Each run stores its requested concurrency (1–8), while each worker process has its own global concurrency cap. Independent DAG tasks can run concurrently up to both limits. Queue leases prevent duplicate task claims. Task leases allow recovery after a worker exits unexpectedly. Provider calls have a bounded timeout; expired tasks are made eligible for another attempt. Retries are limited to normalized transient provider/network errors and use persisted exponential backoff.

## Workspace run and task quotas

The API enforces workspace-scoped limits before accepting new runs. Defaults are 5 active runs and 100 active/pending tasks per workspace. Configure `KEY_MAX_ACTIVE_RUNS_PER_WORKSPACE` (1–1000) and `KEY_MAX_ACTIVE_TASKS_PER_WORKSPACE` (1–10000) per deployment. A run can still contain at most 30 tasks, and requested per-run concurrency remains capped at 8.

Quota checks run inside the workspace transaction and use a PostgreSQL transaction-scoped advisory lock keyed by workspace, so concurrent API instances cannot both pass the same capacity check. Idempotent retries return the existing run without consuming quota again. Requests over a workspace limit return HTTP 429 with a stable error code. These are operational abuse guardrails, not billing or token-spend quotas; do not treat unknown provider pricing or missing usage as zero cost.

## Shared API rate limiting

The API uses the same Redis-compatible broker for atomic, cross-instance request counters. The global API limit is 120 requests per client IP per 60-second window. Authentication is limited to 10 requests per IP per 15-minute window. Provider credential changes are limited to 8 requests per authenticated user per 60-second window, provider validation/session renewal to 10, and direct provider chat to 30.

Counters are created with a single Redis Lua operation and expire automatically at the end of their fixed window. Client identifiers are SHA-256 hashed before being used in Redis keys. The API emits standard `RateLimit-*` headers and `Retry-After` when a limit is exceeded. Health endpoints bypass request limiting so dependency outages remain observable.

The limiter fails closed with HTTP 503 when the shared broker is unavailable in production; it never silently falls back to per-process memory in production. Local development without a configured Redis URL retains the existing in-memory limiter for convenience and is not suitable for multi-instance deployment. All production API instances must use the same private TLS Redis endpoint. Keep Redis persistence disabled as required for provider credential sessions.

## Operational notes

- Do not start the worker inside the HTTP API process.
- Keep the worker login, API runtime login, and migration identity separate.
- Keep the Redis broker private and never log command arguments, credentials or authorization headers.
- The worker records actual provider output and usage when the provider reports it. A downstream task receives the completed outputs of its declared DAG dependencies as structured context; unrelated tasks are not injected. Dependency context is capped at roughly 10k tokens, and oversized context fails explicitly rather than silently truncating evidence.
- A completed run is explicitly marked `verified: false` / `verificationStatus: not_run`. A later verification stage must perform real checks before changing that state.
- Monitor queue age, expired leases, provider errors, worker restarts, and task retry counts.
