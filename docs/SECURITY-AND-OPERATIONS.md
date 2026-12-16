# K.E.Y. security and operations

## Security invariants

1. Provider API keys are customer-owned BYOK secrets. Never persist them in PostgreSQL, browser storage, files, task payloads, URLs, logs, analytics, or error responses.
2. Authenticate every account/workspace operation on the server. Verify workspace membership in the database transaction; a browser-supplied workspace ID is not authorization.
3. Keep API runtime, worker runtime, and migration database identities separate.
4. Never return success for an external action, run, billing operation, verification, or telemetry value that the backend did not actually complete or observe.
5. Do not add a persistence fallback for provider credentials.

## BYOK credential lifecycle

Implementation: `backend/src/security/credential-broker.js`, provider routes in `backend/src/routes/providers.js`, and provider execution in `backend/src/workers/provider-task-executor.js`.

- Credentials live in an in-memory Map owned by the API process.
- Default sliding TTL is 86,400 seconds (24 hours). Active provider use and explicit renewal extend the expiry.
- Configured TTL is validated between 60 seconds and 7 days.
- The store has a maximum of 10,000 active provider sessions.
- Provider connection metadata is persisted; the raw credential is not.
- Run/task records carry provider connection identifiers and model selections, not raw provider keys.
- Disconnect, expiry, API restart, process crash, or Termux termination removes the volatile session. The user must reconnect.
- JavaScript does not guarantee immediate zeroization of immutable strings from RAM; the design guarantees non-persistence, not forensic memory erasure.

Never reintroduce Redis, disk cache, a database vault, or a browser-side key store as a shortcut.

## Single-process deployment constraint

The task worker is started by `backend/src/server.js` inside the API process and receives the same credential broker instance. The worker uses a dedicated PostgreSQL login/member role, but it is not a separate Node process.

This is a deliberate constraint: a separate worker or another API instance would have a different in-memory credential Map. Horizontal scaling and separate worker processes are unsupported until a secure shared-credential architecture is designed, threat-modeled, and reviewed. Do not solve this by copying raw keys into queue rows.

## Database roles and migrations

- API requests use the restricted API runtime database identity.
- Worker connects using `KEY_WORKER_DATABASE_URL` and sets the non-login `key_worker` role.
- Migration execution uses a separate migration identity with the privileges required by the migration set.
- Do not use a superuser or migration owner as the API or worker login.
- Review SQL migration order, data loss, RLS, grants, and rollback implications before applying a migration to shared/production data.
- Migrations 032 and 033 are applied in the live project. Migration 032 grants the restricted runtime role read access to consent history. Migration 033 revokes all current table privileges from `anon` and `authenticated` and removes default table grants for objects created by the `postgres` migration role.
- Direct ACL verification confirms browser-facing roles have no table privileges on the inspected public application tables; `key_app_runtime` retains its required grants. The connected database role cannot alter default privileges owned by `supabase_admin`; do not create application tables as that role without separately hardening its defaults.
- Migration 019 is a destructive provider-credential schema cutover. Historical database backups/WAL may still contain encrypted values from before the migration; rotate/revoke any real keys that existed before cutover. Do not claim backup erasure without provider evidence.

## Origin, CORS and request limits

- `backend/src/security/origin-policy.js` defines the allowed browser-origin policy.
- Development supports configured localhost/loopback and approved private-network preview origins for local/Termux development.
- Production must use the exact configured origin allowlist. Mutation routes use the same canonical origin-policy helper, including comma-separated configured origins. Do not broaden production CORS to arbitrary origins.
- `backend/src/security/process-rate-limiter.js` uses counters held in the process-local broker. Counters are bounded and reset with process lifetime; they are not shared across instances.
- Process-local rate limiting is useful for single-instance development/operation, but is not a complete distributed abuse-control system.

## Health and incident response

Check API health:

```sh
curl -i http://127.0.0.1:4000/api/v1/health
```

Expected production health is HTTP 200 only when the database and task worker are ready. Production returns HTTP 503 when `KEY_WORKER_DATABASE_URL` is missing or the worker fails to start. Development may run without the worker, but queued orchestration will not execute.

If provider connections suddenly require reconnection:
1. Check whether the API process restarted or Termux was terminated.
2. Check API health and server logs using request IDs/error codes only.
3. Confirm the database is reachable and provider metadata remains present.
4. Have the user reconnect the provider through Providers & Models.
5. Never attempt to recover a raw key from task records, backups, logs, or browser storage.

If the worker is unavailable:
1. Check `KEY_WORKER_DATABASE_URL` is configured privately.
2. Verify the worker login is a member of `key_worker` and can connect.
3. Check the API health response's `taskWorker` field.
4. Inspect queue/lease age and worker errors without exposing task secrets.
5. Restart only after diagnosing the cause; API restart clears BYOK sessions.

## Production-readiness boundaries

The current architecture is not, by itself, a production certification. Before a global/commercial launch, separately verify:
- secure multi-instance design or an intentionally single-instance topology with tested availability limits;
- distributed abuse protection and rate-limit strategy;
- database backups, off-site retention and a restore rehearsal;
- monitoring, alerting, incident response and rollback;
- provider adapter coverage, quotas, cost controls and failure behavior;
- billing, email, invitations, object storage and metrics implementations where advertised;
- accessibility, browser/device QA, privacy/legal review and jurisdictional requirements.

MAX is isolated under the top-level `max/` workspace and is not part of the active K.E.Y runtime. See [global release readiness](GLOBAL-RELEASE-READINESS.md) for the dependency-ordered launch checklist.
