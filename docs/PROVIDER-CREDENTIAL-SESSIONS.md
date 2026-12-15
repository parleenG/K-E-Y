# K.E.Y. provider credential sessions

## Promise and boundary

K.E.Y. uses Bring Your Own Key (BYOK). A user supplies a provider API key to connect their own provider account. K.E.Y. does not pool provider subscriptions, reuse one user's credentials for another user, or combine provider quotas.

Provider API keys are not persisted by the application:
- PostgreSQL stores provider metadata only: workspace, provider, display name, fixed provider endpoint, organization metadata, connection status and timestamps.
- Run queues and task payloads store provider connection IDs and model selections only.
- The browser does not write API keys to localStorage, sessionStorage, IndexedDB or URLs.
- Application logs and audit events must never include credential values, request bodies or authorization headers.
- The API keeps keys only in a process-local in-memory Map with a sliding 24-hour TTL. No Redis, database vault, disk cache or persistence fallback is used.

## Session lifecycle

- Default lifetime: **24 hours**.
- Sliding renewal: provider API use and the signed-in app's visible-tab heartbeat renew the TTL to 24 hours.
- The browser heartbeat runs every five minutes while K.E.Y. is visible. Hidden/background tabs do not renew sessions.
- Closing the app does not immediately disconnect a provider. Reopening before expiry can continue using the active session if the API process has not restarted.
- A session that expires, is deleted, or is lost when the broker restarts requires the user to reconnect.
- Explicit disconnect and provider disable delete the broker entry immediately.
- An API restart, process crash, session expiry or explicit removal clears the credential and requires the user to reconnect.
- The broker has no database or disk fallback.

## Architecture

The API process owns the credential Map. The task worker runs inside that same API process and receives the same broker instance. PostgreSQL contains only provider connection metadata. Workers receive a provider connection ID from the task record, verify workspace membership through the existing database context, then request the short-lived credential from the broker. The raw key is never put into the run queue or task payload.

This is intentionally a single-process deployment model. Do not run a separate worker process or horizontally scale API instances: each process has its own credential Map. Multi-instance production requires a separately reviewed secure credential-sharing design. Never reintroduce plaintext Redis or a database vault as a shortcut.

## Configuration

Required:
- KEY_WORKER_DATABASE_URL: dedicated login that is a member of the non-login key_worker role when background orchestration is enabled.
- KEY_CREDENTIAL_SESSION_TTL_SECONDS: optional, defaults to 86400 (24 hours); accepted range is 60 seconds to 7 days.

The old KEY_CREDENTIAL_REDIS_URL and KEY_VAULT_MASTER_KEY are no longer read by the application. Remove the old Redis URL from the private .env.

### Local Termux development

No Redis service is required. Provider keys remain in the API process's memory and are cleared when Termux or the API process stops. After a restart, reconnect providers from Providers & Models. Do not paste .env contents into support chats.

## Reconnect experience

When the broker no longer has a session, the API returns CREDENTIAL_SESSION_EXPIRED, marks the provider needs_reconnect, and does not attempt to retrieve a key from PostgreSQL. The user opens Providers & Models, chooses Reconnect, enters the provider key again, and validates the connection. A successful validation starts a new 24-hour session.

## Operational and security limitations

- An API restart, Termux process termination or loss of volatile memory clears all provider sessions. Users must reconnect.
- The API process owns provider sessions and task execution. The app does not fall back to storing keys in PostgreSQL.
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
- The broker is process-local and has no disk or database persistence.
