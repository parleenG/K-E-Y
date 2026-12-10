# Run lifecycle API

The first run API persists user-submitted objectives and a validated task DAG inside an authenticated workspace transaction.

## Create a run

POST /api/v1/runs

Body:
- workspaceId (required)
- objective (required, up to 10,000 characters)
- projectId (optional)
- tasks (1–30 tasks)
- each task has a unique key, title, instructions, optional assignedAgentId/providerConnectionId/modelId, input object, and dependsOn task keys.

The API validates that dependencies exist and form an acyclic graph. Assigned agents and provider connections must belong to the same workspace; providers must be validated/connected. Tasks without dependencies are stored as ready; dependent tasks are pending. An Idempotency-Key header prevents duplicate run creation.

## Read and cancel

- GET /api/v1/runs?workspaceId=...
- GET /api/v1/runs/:id?workspaceId=...
- POST /api/v1/runs/:id/cancel with workspaceId

All reads and writes run inside a workspace-scoped PostgreSQL transaction. Cross-workspace access is rejected by membership checks and RLS. Cancellation updates the run and all nonterminal tasks in one transaction and appends a real run event.

## Event stream

GET /api/v1/runs/:id/events?workspaceId=...

Returns Server-Sent Events from persisted run_events rows only. The stream supports Last-Event-ID / after cursors and sends keepalive comments. It does not fabricate progress events.

## Current boundary

This API persists runs, task DAGs, lifecycle state, cancellation, and event delivery. It does not yet include the worker that claims ready tasks, invokes providers, handles retries, or marks tasks complete. Until that worker is added, newly created runs remain queued/ready and do not execute automatically.
