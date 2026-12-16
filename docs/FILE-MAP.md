# K.E.Y. source file map

This is a practical navigation index, not a generated exhaustive listing. Use the repository tree and imports for the complete current file inventory. Feature changes should update this map when ownership moves.

## Repository root

| Path | Purpose |
| --- | --- |
| `package.json` | npm workspace scripts and shared development dependencies. |
| `package-lock.json` | Locked dependency graph; commit lockfile changes with dependency changes. |
| `.env.example` | Names and safe placeholders for local configuration; never place real secrets here. |
| `README.md` | Product summary, setup entry point and links into engineering docs. |
| `frontend/` | React/Vite client application. |
| `backend/` | Express API, database layer, security modules, workers and tests. |
| `docs/` | Developer handover, architecture, operations and release notes. |

## Frontend

| Path | Feature / responsibility |
| --- | --- |
| `frontend/src/App.jsx` | Main workspace shell and most state-selected product screens. Start here to trace navigation and screen behavior. |
| `frontend/src/index.css` | Global design tokens, base styles, typography, semantic colors and reduced-motion baseline. |
| `frontend/src/orchestrator-polish.css` | Orchestration composer, empty/active states, focus and responsive behavior. |
| `frontend/src/app-shell-polish.css` | Shell, navigation and shared app layout polish. |
| `frontend/src/my-builds-polish.css` | My Builds library, preview and source/version surface styling. |
| `frontend/src/workspace-management-polish.css` | Project, agent and memory management styling. |
| `frontend/src/integrations-workspace.css` | Provider/integration and agent workspace responsive styling. |
| `frontend/src/HelpCenter.jsx` | Help Center UI. |
| `max/frontend/` | Isolated MAX companion UI, 3D character, animation, voice/status components, styles, and tests. Not imported by K.E.Y. |
| `frontend/src/components/results/CitationRenderer.jsx` | Citation/source presentation and disclosure behavior. |
| `frontend/src/context/ToastContext.jsx` | Shared notification/toast provider. |
| `frontend/src/lib/build-artifacts.js` | Parse/merge project build source artifacts. |
| `frontend/src/lib/zip.js` | ZIP creation for source export. |
| `frontend/src/lib/project-memory-context.js` | Select and bound project memory for tasks. |
| `frontend/src/lib/orchestration-attachments.js` | Attachment validation and composer sizing helpers. |
| `frontend/src/lib/usage-ledger.js` | Usage ledger shaping and CSV conversion. |
| `frontend/src/lib/provider-routing.js` | Provider ranking, cooldown and fallback selection. |
| `frontend/src/lib/voice.js` | Browser voice/dictation helpers. |
| `frontend/test/` | Frontend behavior and source-contract tests. |
| `frontend/tailwind.config.js` | Tailwind content scan and semantic theme configuration. |

## Backend

| Path | Feature / responsibility |
| --- | --- |
| `backend/src/server.js` | Express bootstrap, middleware, route mounts, health endpoints and in-process worker lifecycle. |
| `backend/src/config/env.js` | Load and validate environment configuration. |
| `backend/src/routes/` | Active K.E.Y HTTP API route groups for auth, account, providers, runs, workspace, builds, usage, voice, and chat sessions. |
| `backend/src/security/credential-broker.js` | Volatile BYOK session storage, TTL/renewal, capacity and process rate-limit counters. |
| `backend/src/security/process-rate-limiter.js` | Express adapter for process-local request limits. |
| `backend/src/security/origin-policy.js` | Development/production browser origin allowlist. |
| `backend/src/db/pool.js` | PostgreSQL pool, transaction context, user/workspace scoping and readiness check. |
| `backend/src/db/connection-options.js` | Database SSL/connection options. |
| `backend/src/db/migrate.js` | Ordered database migration runner. |
| `backend/src/workers/worker.js` | Embedded worker bootstrap and queue leasing/release. |
| `backend/src/workers/task-worker.js` | Task DAG polling, concurrency and lifecycle. |
| `backend/src/workers/provider-task-executor.js` | Provider-backed task execution using the shared credential broker. |
| `backend/src/workers/provider-usage-ledger.js` | Persist provider usage observations. |
| `backend/src/workers/provider-usage-pricing.js` | Provider/model pricing helpers. |
| `backend/src/workers/verification.js` | Run verification state and evidence. |
| `max/backend/` | Isolated MAX API, inference adapter, copied auth/database adapters, and tests. Not part of the K.E.Y API process. |
| `backend/test/` | Backend unit/integration tests. |
| `backend/scripts/` | Database role setup and smoke-check scripts. |

## Feature-to-test starting points

| Feature | Test location to inspect first |
| --- | --- |
| BYOK sessions | `backend/test/credential-broker.test.js`, provider route tests, `frontend/test/provider-*.test.js` |
| Health and worker readiness | `backend/test/health.test.js` |
| CORS/origin behavior | `backend/test/origin-policy.test.js` |
| Process rate limiting | `backend/test/process-rate-limiter.test.js` |
| Orchestrator and persisted runs | Frontend orchestration/run tests and backend run/worker tests under `backend/test/` |
| MAX | `max/frontend/src/components/max/*.test.js`, `max/backend/test/`; K.E.Y boundary guard: `frontend/test/max-isolation.test.js` |
| Builds and ZIP export | Frontend build-artifact and ZIP tests under `frontend/test/` |
| Account/legal consent | Frontend account/legal tests and backend auth/account tests under `backend/test/` |

Before relying on a path from this map, confirm it exists on the branch you are working on; names and ownership can change as the application evolves.
