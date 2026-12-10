# KEY

KEY is an independent, globally oriented AI multi-agent orchestration workspace built around the RavenX OS product vision.

## Repository boundary
This is the standalone KEY codebase. It is not the original RavenX repository. Keep source, credentials, environments, deployments, and Git history separate.

## Current status
The Gemini-generated frontend source snapshot is preserved at `source/gemini-frontend-source.txt` and wired as the initial React application at `frontend/src/App.jsx`. This is a reconstructed development foundation, not a production-ready service.

Included: Vite + React frontend, Express API foundation, npm workspaces, environment examples, and API/security audit notes.

Not yet production-ready: authentication, multi-tenant authorization, database/migrations, secure provider vault, provider adapters, orchestration engine, queues, event streaming, billing, email, object storage, observability, backups, deployment automation.

## Requirements
Node.js 20.19+ or 22.12+, npm 10+.

## Run locally
```bash
npm install
npm run dev
```
Frontend: http://localhost:5173
API: http://127.0.0.1:4000/api/v1/health

```bash
npm run build
npm run lint
npm test
```

## Security rules
Never commit secrets or populated `.env` files. Browser storage is user-controlled and is not a secure multi-user database or production credential vault. Enforce tenant authorization on the server. Never log provider secrets or fabricate telemetry. KEY must remain separate from the original RavenX repository.
