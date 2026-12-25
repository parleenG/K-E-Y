# KEY

KEY is an independent, globally oriented AI multi-agent orchestration workspace. It is a separate codebase from the original RavenX repository.

## Current foundation

- React/Vite workspace and Express API.
- PostgreSQL multi-tenant schema, workspace membership checks, and row-level security.
- Account authentication and direct BYOK provider connections with AES-256-GCM encrypted credentials stored in PostgreSQL; the master encryption key remains in API/worker environment variables.
- Server-side provider execution for OpenAI-compatible providers, Anthropic, and Gemini.
- Persisted run/task DAGs, run event streaming, idempotent run creation, and cancellation.
- Separate PostgreSQL-backed worker process with bounded parallel DAG execution, per-run concurrency limits, retry scheduling, and task lease recovery.
- Dependency-result handoff between tasks, with bounded context and explicit unverified completion state.
- The Orchestrator UI submits runs to the backend worker instead of executing specialist tasks in the browser.
- Bounded BYOK cross-provider fallback for transient provider failures, with actual provider/model attribution and no cross-user credential pooling.
- Optional browser dictation, local Whisper transcription, and OmniVoice spoken deliverables through authenticated, bounded service proxies.

This is a working development foundation, not a production-ready global service. Hosting, production database provisioning, billing, email, object storage, monitoring, distributed rate limiting, abuse controls, backups, load testing, and legal/security readiness still need work.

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
   - KEY_BYOK_ENCRYPTION_KEY to a stable 32-byte base64/base64url value. Generate it once with `openssl rand -base64 32`; use the exact same value for API and worker. Keep it out of Git and backups accessible to untrusted users.
   - WEB_ORIGINS to any additional exact frontend origins (comma-separated), such as `http://127.0.0.1:5173` or your current Tailscale URL.

3. No Redis credential broker is required. Provider API keys are encrypted with AES-256-GCM before PostgreSQL storage and decrypted only inside the authenticated API/worker process. Do not change or lose the encryption key: existing credentials cannot be decrypted without it.

4. Apply migrations:

    npm run db:migrate

Migration 019 removed the previous encrypted-key storage. Migration 039 adds the current authenticated-encryption columns and least-privilege API/worker grants. Existing Redis-only provider keys cannot be recovered; reconnect each provider once after applying migration 039.

5. Start the API and frontend:

    npm run dev

6. In a second terminal, start the worker:

    npm run worker

The worker needs a separate database login that is a member of the non-login key_worker role. Follow docs/WORKER-DEPLOYMENT.md to provision it. The API and worker must use the exact same KEY_BYOK_ENCRYPTION_KEY. Do not use the migration owner or a superuser as a runtime login.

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

Never commit secrets or populated .env files. Provider keys are stored only as AES-256-GCM ciphertext in PostgreSQL; the encryption key must never be stored in PostgreSQL or frontend storage. Keep tenant authorization on the server, keep API and worker database roles separate, never log provider secrets, and never fabricate execution or verification telemetry. KEY must remain separate from the original RavenX repository.
