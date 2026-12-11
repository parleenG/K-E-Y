# Run lifecycle API

The run API persists user-submitted objectives and a validated task DAG inside an authenticated workspace transaction. A separate background worker claims and executes eligible tasks.

## Create a run

POST /api/v1/runs

Body:
- workspaceId (required)
- objective (required, up to 10,000 characters)
- projectId (optional)
- concurrency (optional, integer 1–8; defaults to 2)
- tasks (1–30 tasks)
- each task has a unique key, title, instructions, optional assignedAgentId/providerConnectionId/modelId, input object, and dependsOn task keys.

The API validates that dependencies exist and form an acyclic graph. Assigned agents and provider connections must belong to the same workspace; assigned providers must be validated/connected. Tasks without dependencies are stored as ready; dependent tasks are pending. An Idempotency-Key header prevents duplicate run creation.

## Worker execution

The API inserts the run, task rows, dependencies, initial event, and queue row transactionally. A separate worker process claims queue work, enforces per-run concurrency, and uses row locks with SKIP LOCKED to avoid duplicate claims. It leases tasks with fencing tokens and renews leases while work is running.

The worker invokes the assigned provider executor, hands each task only the outputs of its declared dependencies, and bounds dependency context and task input sizes. Transient provider/network failures are retried with persisted exponential backoff up to the task attempt limit. Expired leases are recovered; exhausted tasks fail the run, while unavailable optional independent review is reported without discarding the completed deliverable.

Run the worker separately from the HTTP API using the dedicated worker database login and vault configuration described in [Worker deployment](WORKER-DEPLOYMENT.md).

## Read and cancel

- GET /api/v1/runs?workspaceId=...
- GET /api/v1/runs/:id?workspaceId=...
- POST /api/v1/runs/:id/cancel with workspaceId

Reads and writes run inside workspace-scoped PostgreSQL transactions. Cross-workspace access is rejected by membership checks and RLS. Cancellation updates the run and nonterminal tasks and appends a persisted run event.

## Event stream

GET /api/v1/runs/:id/events?workspaceId=...

Returns Server-Sent Events from persisted run_events rows only. The stream supports Last-Event-ID / after cursors and sends keepalive comments. It does not fabricate progress events.

## Verification boundary

After tasks settle, the worker runs the configured verification stage. The run result distinguishes actual verified outcomes from structural checks, issues found, inconclusive evidence, unavailable review, and verification not run. A task being completed does not by itself mean the deliverable is verified. UI copy and My Builds must preserve that distinction.

## Operational boundary

The API and worker are separate processes with distinct database roles. Configure a dedicated worker login, keep the vault master key out of source control, and monitor queue age, retries, lease recovery, provider errors, and worker restarts. See [Worker deployment](WORKER-DEPLOYMENT.md).

This document describes the current worker-backed lifecycle. It does not imply production readiness; deployment, monitoring, backup/restore, load, abuse, and security readiness still require separate validation.
