# K.E.Y Full Application Audit — 15 December 2026

## Executive summary

This audit reviewed the current free-only release branch across the React/Vite frontend, Express API, provider credential flow, PostgreSQL runtime permissions, background worker, authentication, MAX configuration, and release readiness.

The provider-key failure had a concrete database root cause. Several additional frontend defects were found and corrected in the same isolated fix branch.

**The provider fix is implemented in source, but it is not yet runtime-verified.** GitHub Actions runs are terminating before any workflow step starts; the jobs have no step output or logs. No backend/frontend test suite or production build has been confirmed as passing for this latest branch state. A real provider key has not been used to retest the flow after the fix.

No production schema, rows, credentials, DNS, deployment, or hosting configuration were changed.

## Confirmed defects and fixes

### 1. Provider API-key save returned “Service temporarily unavailable”

**Root cause confirmed from Supabase PostgreSQL logs**

- SQLSTATE: `42501`
- PostgreSQL error: `permission denied for table workspaces`
- Failing statement: `SELECT id FROM workspaces WHERE id=$1 FOR UPDATE`
- The restricted `key_app_runtime` role has `SELECT` and `INSERT` on `workspaces`, but intentionally does not have `UPDATE`.
- PostgreSQL requires `UPDATE` privilege for `SELECT ... FOR UPDATE`.
- The API error handler returned a generic 500 response, hiding the SQL permission failure.

**Fix implemented**

- Removed the unnecessary workspace row lock from provider creation.
- Workspace membership and tenant authorization remain enforced by `withWorkspaceTransaction`.
- Provider creation has no plan quota that needs serialization.
- Removed broad test-only table and sequence grants from the provider integration test so it now exercises the restricted production runtime role.
- Added safe structured backend diagnostics that record request ID, method, path, error class, dependency code, and PostgreSQL SQLSTATE without logging request bodies, credentials, or raw database error messages.

**Security impact:** no broader database permissions were granted; provider keys remain in volatile server memory only.

### 2. Gemini showed “Connected” without a user API key

**Root cause confirmed in frontend source**

- `DEFAULT_PROVIDERS` seeded Gemini with `enabled: true` and `status: 'connected'`.
- The seed contained no API key and no server connection ID.
- Cached provider state could survive after the backend returned an empty provider list.
- Cached credential expiry metadata could also make an expired session look reusable.

**Fix implemented**

- Removed the fake default Gemini connection.
- Gemini is now explicitly BYOK; no default/platform runtime is claimed.
- Normalizes cached cloud-provider state to disconnected/reconnect-required until the authenticated server confirms the session.
- Clears cached credential-expiry and validation timestamps before server reconciliation.
- Treats the server provider list as authoritative and removes stale cloud-provider badges when no server connection exists.
- Preserves local runtime entries and user model preferences when reconciling real server connections.
- Clears provider-key input state after a failed save or when the credential modal closes.

### 3. Dark mode was visually inconsistent

**Root cause confirmed in stylesheets**

- The theme switch changed theme attributes, but many components retained hard-coded light surfaces and colors.
- Orchestrator, My Builds, Help Center, MAX, integration cards, and dialogs did not consistently use the same dark palette.
- The previous dark tokens differed from the intended shared theme.

**Fix implemented**

- Unified the dark palette around a restrained navy/slate system.
- Added consistent canvas, surface, sidebar, text, border, accent, and semantic status tokens.
- Added dark-surface mappings for common Tailwind neutral and tinted utility classes.
- Added explicit dark styles for Orchestrator, My Builds, Help Center illustrations/cards, MAX surfaces, integration forms, dialogs, and semantic status colors.
- Added stylesheet regression assertions for the theme tokens and major dark-mode component surfaces.

The actual rendered result still needs a visual check on the Android device and a desktop viewport.

### 4. Workspace synchronization could apply stale results

**Root cause confirmed in frontend source**

Workspace synchronization and build hydration could continue after the user changed workspace. A late response could update state belonging to the newly selected workspace.

**Fix implemented**

- Added cancellation checks before state updates and between asynchronous migration steps.
- Cleanup now marks the old synchronization as cancelled and clears only its own synchronization key.
- Added equivalent stale-response protection to provider-list requests and build hydration.
- Added regression assertions for the lifecycle guards.

### 5. Unsupported global event-stream request

The frontend attempted to open `/api/v1/events/stream`, but the backend does not expose that route. The actual supported server event stream is scoped to a run at `/api/v1/runs/:id/events`.

**Fix implemented:** removed the unsupported global EventSource request. Per-run event streams and polling remain in place.

## Backend and security review

### Provider credentials

- Provider keys are accepted through authenticated provider routes.
- Supported provider endpoints are allowlisted; custom arbitrary provider URLs are not used by this route.
- Credentials are held in process-memory sessions with a default 24-hour sliding TTL.
- Provider secrets are not returned in API responses or written to PostgreSQL.
- The old encrypted credential columns were removed by the existing historical migration; no new migration was applied during this audit.
- API restarts clear in-memory credentials, requiring reconnection.
- The broker has a finite process capacity and request throttles. These are infrastructure/abuse protections, not subscription tiers.

### Tenant authorization and database roles

- Provider operations use workspace-scoped transactions and active membership checks.
- `key_app_runtime` has restricted grants; the provider fix respects them.
- Other inspected row-lock operations target tables for which the runtime/worker roles have the required update grants.
- The migration runner keys its ledger by full migration filename, so duplicate numeric prefixes such as `010_...` and `013_...` do not collide in its ledger.
- Existing production schema and data were left untouched.

### API and authentication

- Passwords use salted scrypt hashes.
- Session tokens are hashed in PostgreSQL; session cookies are HttpOnly and SameSite=Lax, with Secure and a __Host- cookie in production.
- Authenticated API routes use workspace membership checks and parameterized SQL.
- Client-supplied `x-byok-key` headers are rejected.
- API error logs now include sanitized diagnostic codes without logging credentials.

## Remaining issues and release blockers

These are not claimed as fixed by this branch.

1. **Validation is outstanding.** The latest GitHub Actions workflow jobs fail before any step starts and expose no step logs. This is not evidence of a passing or failing application test. Run the backend tests, frontend tests, lint, and frontend build locally before treating the branch as verified.
2. **Provider live retest is outstanding.** After pulling this branch, add a real provider key locally and confirm the POST, model validation, GET listing, chat request, reconnect, and delete flows.
3. **MAX is not operational until configured.** `KEY_MAX_INFERENCE_BASE_URL`, `KEY_MAX_INFERENCE_API_KEY`, and `KEY_MAX_INFERENCE_MODEL` are blank in the example environment. MAX must remain unavailable until a platform-owned inference service is selected, configured, and its cost/terms/privacy reviewed. It has no BYOK fallback.
4. **The task worker is optional in the current environment template.** Without `KEY_WORKER_DATABASE_URL`, the API reports `taskWorker: not_configured` and queued orchestration work will not execute. Configure and verify the separate worker login before relying on runs. The API health endpoint currently considers database availability sufficient for HTTP 200, so a healthy API response does not prove the worker is ready; check `checks.taskWorker` as well.
5. **Container binding needs an explicit production override.** The API defaults to `127.0.0.1`; a container or remote host deployment must set `API_HOST=0.0.0.0` (with the platform's network controls) or the service may not be reachable from outside the process. The current `.env.example` value is appropriate for local development, not a public container deployment.
6. **Credential and rate-limit state are process-local.** This is suitable only for the current single-process architecture. Restarts lose provider sessions; multiple API instances do not share credentials or rate-limit counters. A serverless/global deployment requires a different secure credential and worker coordination design.
7. **Authentication is incomplete for a public global launch.** There is no email-verification issuance/verification flow and no password-reset workflow. Login currently permits an account whose email is unverified. 2FA is also absent. Existing-account migration and re-verification policy must be designed before enforcing verification.
8. **Account export and deletion are not implemented.** The frontend controls are deliberately disabled; the account API currently supports consent history/preferences only.
9. **Workspace invitations and server telemetry endpoints are incomplete.** The frontend references `/api/v1/workspaces/:id/invitations` and `/api/v1/metrics`, but the current Express server does not mount those routes. The UI should continue to present them as unavailable rather than implying they work.
10. **The legal-document API is not mounted.** The legal UI has local content fallback, but `/api/v1/legal` is not a current backend route.
11. **A legacy ProvidersPage component is not wired into the active App shell.** It still references obsolete `/providers/connect` and `/disconnect` paths; do not re-enable that component without aligning it to the authenticated provider-session API.
12. **Free product access is not literally unlimited infrastructure.** Abuse throttles, concurrency guardrails, provider session capacity, database limits, and external model-provider billing still apply. BYOK usage is billed by the selected provider.

## Validation status

| Check | Status |
|---|---|
| Supabase permission evidence | Confirmed |
| Runtime database grants inspected | Confirmed |
| Provider route source fix | Implemented |
| Restricted-role regression test | Updated; execution pending |
| Gemini phantom status fix | Implemented |
| Dark theme token/component fixes | Implemented; device visual check pending |
| Workspace/build stale-response fixes | Implemented; execution pending |
| Unsupported global event request removed | Implemented |
| Backend test suite | Not run successfully in this environment |
| Frontend test suite | Not run successfully in this environment |
| Lint and production build | Not run successfully in this environment |
| Real provider API-key retest | Pending local runtime |
| Production deployment/database mutation | Not performed |

## Recommended local verification

Run these from the repository after checking that your working tree has no uncommitted work you need to preserve:

```bash
cd ~/K-E-Y
git status -sb
git fetch origin
git switch fix/provider-api-key-save-permissions
git pull --ff-only origin fix/provider-api-key-save-permissions
npm test --workspace=backend
npm test --workspace=frontend
npm run build --workspace=frontend
npm run lint
```

Then start the API and frontend in separate Termux sessions and retest provider creation. Never paste an actual API key into chat or terminal screenshots.

## Change boundary

All source changes in this audit are on the isolated branch `fix/provider-api-key-save-permissions` and its draft PR. No merge, deployment, production database write, migration, DNS change, paid service, or secret creation was performed.
