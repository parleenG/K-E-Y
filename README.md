# KEY

KEY is an independent, globally oriented AI multi-agent orchestration workspace. It is a separate codebase from the original RavenX repository.

## Current foundation

- React/Vite workspace and Express API.
- PostgreSQL multi-tenant schema, workspace membership checks, and row-level security.
- Account authentication and BYOK provider sessions held only in volatile API-process memory.
- Server-side provider execution for OpenAI-compatible providers, Anthropic, and Gemini.
- Persisted run/task DAGs, run event streaming, idempotent run creation, and cancellation.
- In-process PostgreSQL-backed worker sharing the API's volatile credential memory, with bounded parallel DAG execution, per-run concurrency limits, retry scheduling, and task lease recovery.
- Dependency-result handoff between tasks, with bounded context and explicit unverified completion state.
- The Orchestrator UI submits runs to the backend worker instead of executing specialist tasks in the browser.
- Bounded BYOK cross-provider fallback for transient provider failures, with actual provider/model attribution and no cross-user credential pooling.
- Optional browser dictation, local Whisper transcription, and OmniVoice spoken deliverables through authenticated, bounded service proxies.

This is a working development foundation, not a production-ready global service. Hosting, production database provisioning, email, object storage, monitoring, abuse controls, backups, load testing, and legal/security readiness still need work.

## Requirements

Node.js 20.19+ (or 22.12+) and npm 10+.

## Local setup

1. Install dependencies:

```sh
npm install
```

2. Configure .env using .env.example. Set:
   - DATABASE_URL to the restricted PostgreSQL API runtime login.
   - KEY_WORKER_DATABASE_URL to the separate worker login.
   - KEY_CREDENTIAL_SESSION_TTL_SECONDS to 86400 (24 hours), unless intentionally changed.

3. Apply migrations:

    npm run db:migrate

Migration 019 is a destructive cutover: it drops the old encrypted provider-key columns and marks existing provider connections as needing reconnection. If real provider keys were previously connected, rotate/revoke them with their providers after cutover; old database backups may retain historical encrypted values.

4. Start the API and frontend:

    npm run dev

The task worker starts inside the API process when KEY_WORKER_DATABASE_URL is configured. Do not launch a separate worker process; process-memory BYOK credentials are not shared across processes. The worker login must be a member of the non-login key_worker role.

Frontend: http://localhost:5173

API health: http://127.0.0.1:4000/api/v1/health

## Android / Termux local preview

Follow [Termux local preview setup](docs/TERMUX-LOCAL-PREVIEW.md) to run the complete integrated workspace, API, PostgreSQL worker, and My Builds artifact preview on an Android device.

## Optional voice services

See [Provider intelligence and voice services](docs/PROVIDER-INTELLIGENCE-AND-VOICE.md) for local Whisper and OmniVoice sidecar setup, privacy boundaries, and fallback behavior.

## Validation

```sh
npm run lint
npm run build
npm test
```

## Security rules

Never commit secrets or populated .env files. Provider keys are held only in volatile API-process memory for renewable 24-hour sessions; they are never persisted in PostgreSQL or browser storage. API restarts clear provider sessions and require reconnection. Do not silently fall back to a database vault. Keep tenant authorization on the server, keep API and worker database roles separate, never log provider secrets, and never fabricate execution or verification telemetry. KEY must remain separate from the original RavenX repository.

## Developer documentation

Start with the [engineering documentation index](docs/README.md). It links to the developer handbook, frontend and backend architecture guides, source file map, BYOK/security operations guide, API audit, and global release-readiness checklist.


## Free-only product model
K.E.Y. is free for everyone: no subscriptions, paid tiers or checkout. BYOK model usage is billed directly by each provider to the user's own account. MAX is free when platform-owned inference is configured.
