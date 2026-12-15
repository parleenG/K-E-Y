# K.E.Y. developer handbook

This is the onboarding path for an engineer joining the K.E.Y. codebase. Read this before changing authentication, providers, orchestration, database migrations, or the application shell.

## 1. Product and repository

K.E.Y. is a React/Vite workspace backed by an Express API and PostgreSQL. The Orchestrator persists runs and tasks in the backend; the worker executes task DAGs. Provider connections use BYOK: a user supplies their own provider credential and K.E.Y. keeps it only in volatile API-process memory.

Repository: `parleenG/K-E-Y`

The product is independent of the historical RavenX codebase. Do not reintroduce RavenX branding, storage keys, or credentials.

## 2. Runtime requirements

- Node.js 20.19+ (Node 22 is also used in the development environment).
- npm 10+.
- PostgreSQL/Supabase credentials for authenticated backend workflows.
- A dedicated worker database login when background orchestration is enabled.
- No Redis service or Redis package is required by the current architecture.

Use the root npm workspace. Install from the repository root:

```sh
npm install
```

Create a private local `.env` from `.env.example`. Set at minimum:

- `DATABASE_URL`: restricted API runtime PostgreSQL connection.
- `WEB_ORIGIN`: frontend origin allowed by the API.
- `KEY_WORKER_DATABASE_URL`: dedicated login that is a member of the non-login `key_worker` role, when orchestration worker execution is enabled.
- `KEY_CREDENTIAL_SESSION_TTL_SECONDS`: optional; defaults to 86400 seconds.

Do not commit `.env`, paste its contents into tickets/chat, or use a migration-owner/superuser account as an application runtime login.

## 3. Run the application

Combined development mode:

```sh
npm run dev
```

Separate processes/terminals:

```sh
npm run dev:api
npm run dev:web
```

The API defaults to `http://127.0.0.1:4000`; Vite defaults to port 5173 and is exposed on the local network by the workspace script. Health endpoint:

```sh
curl -i http://127.0.0.1:4000/api/v1/health
```

The task worker starts inside the API process when `KEY_WORKER_DATABASE_URL` is configured. Do not start a second worker process: it would not share the API process's volatile BYOK credential Map. Redis is not part of startup.

On Android/Termux, see [Termux local preview](TERMUX-LOCAL-PREVIEW.md). If the API process is restarted or Android terminates Termux, volatile provider sessions are lost; reconnect providers in the app.

## 4. Useful commands

Run from the repository root:

```sh
npm run lint
npm run test
npm run build
npm run db:migrate
npm run db:smoke
git diff --check
git status --short
```

Workspace-specific commands:

```sh
npm run test --workspace=backend
npm run test --workspace=frontend
npm run build --workspace=frontend
npm run lint --workspace=frontend
npm run check --workspace=backend
```

Database migrations are real schema changes. Review every migration and its rollback/compatibility implications. Never run migrations against a production database without an approved migration plan and backup/restore evidence.

## 5. Code navigation

- Start with [the file map](FILE-MAP.md).
- Frontend behavior and screen ownership: [frontend architecture](FRONTEND-ARCHITECTURE.md).
- API and persistence behavior: [backend architecture](BACKEND-ARCHITECTURE.md).
- Credential, tenant, and deployment constraints: [security and operations](SECURITY-AND-OPERATIONS.md).

## 6. Development workflow

1. Pull the latest target branch and create a focused feature/fix branch.
2. Read the feature's route/component, its tests, and the corresponding architecture note before editing.
3. Preserve existing API contracts, tenant scoping, provider entitlements, and user-facing states.
4. Add or update tests with the behavior change.
5. Run the smallest relevant test first, then lint, full tests, and production build when feasible.
6. Inspect `git diff --check`, `git diff`, and `git status`; ensure no secrets, local backups, generated output, or environment files are included.
7. Update the relevant Markdown documentation in the same PR.
8. Record exactly which checks ran and which did not. Never report an unrun test as passing.

Do not merge, deploy, mutate live data, or change production configuration without explicit project-owner approval.

## 7. Important product constraints

- BYOK keys must never be stored in browser storage, PostgreSQL, task payloads, URLs, logs, or telemetry.
- Provider integration entitlements must remain Free 2 / Plus 4 / Pro 7 / Team 15 / Ultimate unlimited.
- MAX managed inference is separate from user BYOK. Never expose platform inference credentials to the browser or silently fall back to a user's provider key.
- The Orchestrator must reflect persisted backend run/task state. Do not fabricate tasks, completion, verification, cost, or telemetry.
- Preserve the restored light, compact, mobile-first workspace direction. Do not reintroduce a timed splash gate, generic provider UI, or a decorative live topology canvas.
- The current API/worker model is single-process for credential sharing. Multi-instance deployment is blocked until a reviewed secure credential-sharing design exists.

## 8. Current limitations

The application is a development foundation, not a certified global production service. Consult [API integration audit](API-INTEGRATION-AUDIT.md) and [global release readiness](GLOBAL-RELEASE-READINESS.md) before describing billing, invitations/email, metrics, general document upload/storage, backups, monitoring, or production resilience as complete.

Last reviewed: 2026-12-15.
