# K.E.Y. provider credential sessions

## Promise and boundary

K.E.Y. uses Bring Your Own Key (BYOK). A user supplies a provider API key to connect their own provider account. K.E.Y. does not pool provider subscriptions, reuse one user's credentials for another user, or combine provider quotas.

Provider API keys are not persisted by the application:
- PostgreSQL stores provider metadata only: workspace, provider, display name, fixed provider endpoint, organization metadata, connection status and timestamps.
- Run queues and task payloads store provider connection IDs and model selections only.
- The browser does not write API keys to localStorage, sessionStorage, IndexedDB or URLs.
- Application logs and audit events must never include credential values, request bodies or authorization headers.
- The credential broker keeps keys in volatile Redis memory with RDB snapshots and AOF disabled. It rejects Redis instances whose persistence settings cannot be verified.

## Session lifecycle

- Default lifetime: **24 hours**.
- Sliding renewal: provider API use and the signed-in app's visible-tab heartbeat renew the TTL to 24 hours.
- The browser heartbeat runs every five minutes while K.E.Y. is visible. Hidden/background tabs do not renew sessions.
- Closing the app does not immediately disconnect a provider. Reopening before expiry can continue using the active session.
- A session that expires, is deleted, or is lost when the broker restarts requires the user to reconnect.
- Explicit disconnect and provider disable delete the broker entry immediately.
- Redis loss, broker restart, eviction or outage fails closed: tasks cannot access a key and the UI asks the user to reconnect.
- The broker has no database or disk fallback.

## Architecture

The API and isolated task workers share the same Redis-compatible broker. PostgreSQL contains only provider connection metadata. Workers receive a provider connection ID from the task record, verify workspace membership through the existing database context, then request the short-lived credential from the broker. The raw key is never put into the run queue or task payload.

Redis keys are scoped by workspace ID and provider connection ID. Redis is private to the API and worker network. Production uses TLS (rediss://). Redis persistence must be disabled:
- save ""
- appendonly no
- maxmemory-policy noeviction
- slowlog-log-slower-than -1

The application verifies CONFIG GET save, CONFIG GET appendonly and CONFIG GET maxmemory-policy and CONFIG GET slowlog-log-slower-than before its first credential operation. If those settings cannot be inspected or persistence is enabled, the broker refuses to serve credential operations. Do not grant public access to Redis. Use a dedicated ACL user restricted to the required commands and key prefix where possible; allow CONFIG GET for save and appendonly to the application startup identity or run a trusted broker preflight.

A Redis-compatible broker is shared infrastructure, not a browser-facing API. Protect it with network isolation, authentication, TLS in production, resource limits and monitoring that never records command arguments. Disable host swap or use encrypted swap; do not enable provider-key snapshots, backups, RDB, AOF or disk-based persistence.

## Configuration

Required:
- KEY_CREDENTIAL_REDIS_URL: redis://127.0.0.1:6379 for local development; rediss://... for production.
- KEY_CREDENTIAL_SESSION_TTL_SECONDS: optional, defaults to 86400 (24 hours); accepted range is 60 seconds to 7 days.

Production must use TLS and a Redis deployment explicitly configured for volatile-only operation. The URL is infrastructure configuration and must not be committed. The old KEY_VAULT_MASTER_KEY is no longer read by the application.

### Local Termux development

Install Redis once with the Termux package manager if it is not present. Start a separate Termux session and run Redis with persistence disabled:

    redis-server --save "" --appendonly no --maxmemory-policy noeviction --slowlog-log-slower-than -1

Set the local broker URL in the private project .env:

    KEY_CREDENTIAL_REDIS_URL=redis://127.0.0.1:6379
    KEY_CREDENTIAL_SESSION_TTL_SECONDS=86400

Keep the Redis process running while the API and worker are in use. The API and worker each connect to this same local Redis instance. Stopping or restarting Redis clears all active provider sessions. Do not paste .env contents into support chats.

## Reconnect experience

When the broker no longer has a session, the API returns CREDENTIAL_SESSION_EXPIRED, marks the provider needs_reconnect, and does not attempt to retrieve a key from PostgreSQL. The user opens Providers & Models, chooses Reconnect, enters the provider key again, and validates the connection. A successful validation starts a new 24-hour session.

## Operational and security limitations

- A broker restart, Redis restart, Redis flush, eviction, or loss of volatile memory clears all provider sessions. Users must reconnect.
- A Redis outage prevents new provider connections and task execution. The app does not fall back to storing keys in PostgreSQL.
- The 24-hour sliding lifetime depends on active use. A closed app does not renew the session; if it remains closed past expiry, reconnection is required.
- JavaScript runtimes cannot guarantee immediate zeroization of immutable strings in process memory. The design minimizes exposure and never persists API keys; it does not claim cryptographic erasure from RAM.
- A provider can still reject requests due to invalid/revoked keys, model permissions, account credits, rate limits, region restrictions or outages.
- Provider billing and terms remain with the user's provider account. Prompts and files sent to a provider are processed by that provider under its own terms and retention policies.

## Existing vault migration

Migration 019_zero_persistence_provider_credentials.sql marks connected providers as needs_reconnect and drops the four encrypted credential columns from provider_connections. This is intentionally destructive: all previously saved provider credentials are removed from the live schema and cannot be recovered by K.E.Y.

PostgreSQL backups, WAL archives or provider backups created before the migration may still contain historical encrypted values. If real keys were connected before this migration, rotate/revoke those keys in their provider consoles after cutover. Do not claim historical backup erasure unless the database provider confirms the relevant retention and backup purge process.

## Verification requirements

Tests must prove:
- The database schema has no provider credential columns.
- API responses, audit logs, task records and worker results contain no provider key.
- API and worker use the same broker scope.
- Provider use and visible-app heartbeats renew the 24-hour sliding TTL.
- Expired or missing sessions fail closed with an actionable reconnect error.
- Disconnect, disable and delete remove the broker entry.
- The broker refuses Redis configurations with RDB snapshots or AOF enabled.
