# KEY

KEY is an independent, globally oriented AI multi-agent orchestration workspace. It is a separate codebase from the original RavenX repository.

## Current foundation

- React/Vite workspace and Express API.
- PostgreSQL multi-tenant schema, workspace membership checks, and row-level security.
- Account authentication and server-side BYOK credential vault.
- Server-side provider execution for OpenAI-compatible providers, Anthropic, and Gemini.
- Persisted run/task DAGs, run event streaming, idempotent run creation, and cancellation.
- Separate PostgreSQL-backed worker process with bounded parallel DAG execution, per-run concurrency limits, retry scheduling, and task lease recovery.
- Dependency-result handoff between tasks, with bounded context and explicit unverified completion state.
- The Orchestrator UI submits runs to the backend worker instead of executing specialist tasks in the browser.
- Bounded BYOK cross-provider fallback for transient provider failures, with actual provider/model attribution and no cross-user credential pooling.
- Optional browser dictation, local Whisper transcription, and OmniVoice spoken deliverables through authenticated, bounded service proxies.

This is a working development foundation, not a production-ready global service. Hosting, production database provisioning, managed key storage/rotation, billing, email, object storage, monitoring, abuse controls, backups, load testing, and legal/security readiness still need work.

## Requirements

Node.js 20.19+ (or 22.12+) and npm 10+.

## Local setup

1. Install dependencies:

```sh
npm install
```

2. Configure `.env` using `.env.example`. Set:
   - `DATABASE_URL` to the PostgreSQL database.
   - `KEY_VAULT_MASTER_KEY` to a generated 32-byte base64url key.
   - `KEY_VAULT_KEY_VERSION` consistently for API and worker.

3. Apply migrations:

```sh
npm run db:migrate
```

4. Start the API and frontend:

```sh
npm run dev
```

5. In a second terminal, start the worker:

```sh
npm run worker
```

The worker needs a separate database login that is a member of the non-login `key_worker` role. Follow [Worker deployment](docs/WORKER-DEPLOYMENT.md) to provision it and set `KEY_WORKER_DATABASE_URL`. Use the same vault master key and version for API and worker. Do not use the migration owner or a superuser as a runtime login.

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

Never commit secrets or populated `.env` files. Browser storage is user-controlled and is not a secure multi-user database or credential vault. Keep tenant authorization on the server, keep API and worker database roles separate, never log provider secrets, and never fabricate execution or verification telemetry. KEY must remain separate from the original RavenX repository.
