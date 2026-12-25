# KEY background worker

The API and task worker are separate processes. The API writes a run and its queue row in the same workspace-scoped transaction. A worker leases queue rows with `FOR UPDATE SKIP LOCKED`, then processes tasks inside a verified workspace transaction.

## Database roles

Migration `008_worker_queue.sql` creates the non-login `key_worker` role and grants only queue access plus the table permissions needed for workspace-scoped task execution. Migration `009_worker_permissions_and_leases.sql` adds provider-connection read access and task leases.

Provision a dedicated login through the database administrator (do not use the migration owner or a superuser as the worker login):

```sql
CREATE ROLE key_worker_login LOGIN PASSWORD 'use-a-generated-secret';
GRANT key_worker TO key_worker_login;
```

The worker sets `ROLE key_worker` on each connection. Store the login URL as `KEY_WORKER_DATABASE_URL`. Do not reuse the API database login. The worker role can read queue metadata across workspaces, but task, run, membership and provider-connection metadata reads are still constrained by the transaction's user/workspace context and row-level security. Provider API keys are stored as AES-256-GCM ciphertext in PostgreSQL and decrypted inside the worker only when a workspace-scoped task needs them.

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
- `KEY_BYOK_ENCRYPTION_KEY`: same stable 32-byte base64/base64url encryption key used by the API. Generate once with `openssl rand -base64 32`; never commit it or rotate it without a planned credential re-encryption.
- `DATABASE_SSL=true` in production.

Keep `KEY_BYOK_ENCRYPTION_KEY` identical across API and worker instances. The database stores ciphertext, nonce, authentication tag and key version; the master key remains in the process environment. If the master key is lost, stored provider keys cannot be recovered and must be replaced. Existing volatile-broker keys cannot be recovered and must be re-entered once after migration 039.\n\nOptional:
- `KEY_WORKER_POOL_MAX` (default 5)
- `KEY_WORKER_POLL_MS` (default 1000)
- `KEY_WORKER_CONCURRENCY` (default 2; global worker-process concurrency, capped at 8)

Scale by running multiple worker instances. Each run stores its requested concurrency (1–8), while each worker process has its own global concurrency cap. Independent DAG tasks can run concurrently up to both limits. Queue leases prevent duplicate task claims. Task leases allow recovery after a worker exits unexpectedly. Provider calls have a bounded timeout; expired tasks are made eligible for another attempt. Retries are limited to normalized transient provider/network errors and use persisted exponential backoff.

## Workspace run and task quotas

The API enforces workspace-scoped limits before accepting new runs. Defaults are 5 active runs and 100 active/pending tasks per workspace. Configure `KEY_MAX_ACTIVE_RUNS_PER_WORKSPACE` (1–1000) and `KEY_MAX_ACTIVE_TASKS_PER_WORKSPACE` (1–10000) per deployment. A run can still contain at most 30 tasks, and requested per-run concurrency remains capped at 8.

Quota checks run inside the workspace transaction and use a PostgreSQL transaction-scoped advisory lock keyed by workspace, so concurrent API instances cannot both pass the same capacity check. Idempotent retries return the existing run without consuming quota again. Requests over a workspace limit return HTTP 429 with a stable error code. These are operational abuse guardrails, not billing or token-spend quotas; do not treat unknown provider pricing or missing usage as zero cost.

## API rate limiting

The API currently uses the built-in in-memory `express-rate-limit` store. This is suitable for a single local/API instance, but counters are not shared across replicas. Before horizontally scaling production API instances, configure a dedicated distributed rate-limit store that is separate from BYOK credential storage.\n\n## Operational notes

- Do not start the worker inside the HTTP API process.
- Keep the worker login, API runtime login, and migration identity separate.
- Keep the BYOK master key in a secret manager/environment variable and never log credentials or authorization headers.
- The worker records actual provider output and usage when the provider reports it. A downstream task receives the completed outputs of its declared DAG dependencies as structured context; unrelated tasks are not injected. Dependency context is capped at roughly 10k tokens, and oversized context fails explicitly rather than silently truncating evidence.
- A completed run is explicitly marked `verified: false` / `verificationStatus: not_run`. A later verification stage must perform real checks before changing that state.
- Monitor queue age, expired leases, provider errors, worker restarts, and task retry counts.
