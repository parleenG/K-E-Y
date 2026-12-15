# Zero-Cost Global Launch Architecture Audit

**Status:** Architecture assessment only — no deployment, production database writes, migrations, or PR merges.
**Audited branch:** `feat/free-unlimited-max-free`
**Working branch:** `docs/zero-cost-global-launch-architecture`
**Product target:** Global public self-registration; free access; BYOK; MAX free when a sustainable inference service is available.

## Executive decision

Use **Cloudflare Pages as the first frontend-hosting candidate**, with a `pages.dev` address if the chosen project name is available. Do not use Vercel Hobby as the default host for an official public product: Vercel describes Hobby as personal, non-commercial use. A Cloudflare Pages/Workers deployment is a candidate, not yet an approved production architecture.

The existing K.E.Y backend cannot safely be copied unchanged into a serverless/edge runtime. A zero-cost launch is possible only if the runtime adaptation, quotas, email delivery, and MAX inference constraints are solved and verified. Free-tier quotas are hard ceilings, not an unlimited production guarantee.

## Repository findings

### Frontend

- React 19 + Vite 6.
- `frontend/vite.config.js` proxies `/api` to a local Express API at `127.0.0.1:4000`.
- Static Vite output is a reasonable Pages candidate.
- Production build must use a same-origin API base path or a configured public API URL; the development proxy is not a production API deployment.

### Backend runtime coupling

- Express API currently starts a long-lived Node HTTP server in `backend/src/server.js`.
- The embedded task worker starts inside that API process when `KEY_WORKER_DATABASE_URL` is configured.
- `backend/src/workers/worker.js` polls PostgreSQL every second and executes queued tasks.
- `backend/src/security/credential-broker.js` stores provider secrets and process-local rate-limit counters in JavaScript `Map` instances.
- The worker shares the same in-process credential broker with the API. This is an intentional security boundary: provider secrets are volatile and are not stored in PostgreSQL or browser storage.
- A serverless platform can create multiple isolates/instances and evict idle instances. A normal Worker global `Map` is therefore not a reliable shared credential store or distributed rate limiter.
- The current design must not be deployed unchanged behind a horizontally scaled or ephemeral runtime. It could lose credentials between requests or route a task to an instance that does not hold the secret.
- The one-second polling loop and long-lived `pg.Pool` are not a suitable background-worker model for request-scoped Workers. They need a durable scheduling/coordination design and explicit execution tests.
- The current API uses Node APIs including `node:crypto`, `Buffer`, Express middleware, and `pg`. Cloudflare supports Express with Node compatibility, but each dependency and API path still needs a runtime compatibility test.

### Database and existing data

- The connected Supabase project is active and hosted in `ap-southeast-2`.
- The existing public schema includes user, workspace, membership, session, provider connection, project, agent, run, task/queue, build, usage, and MAX tables.
- Public tables inspected have RLS enabled.
- The database still contains legacy billing metadata such as `workspaces.plan_code` and `max_subscriptions`. Treat these as historical schema/data; do not drop or rewrite them as part of hosting work.
- Existing migrations are present. No migration was applied and no production rows were changed during this audit.
- The repo's `.env.example` currently says to use the Supabase session pooler. Supabase documents transaction pooling as the option for serverless/short-lived connections. K.E.Y currently performs role setup and transaction-local tenant context in separate steps; this must be refactored and tested before switching pool modes. Do not simply change the connection string.

### Authentication and global registration

- Registration currently enforces an 18+ eligibility check and records age-attestation evidence.
- The registration route currently creates an authenticated session immediately and returns an unverified account; email verification and password recovery are not yet implemented in the audited route.
- The global launch must retain a clear, lawful age policy. Do not silently remove the existing age gate.
- A reliable public transactional-email path is a release blocker. No custom domain is currently owned, so sender verification and deliverability must be solved before public self-registration is advertised.

### MAX

- MAX uses a server-owned inference endpoint and API key.
- It intentionally returns `MAX_INFERENCE_NOT_CONFIGURED` when platform inference is missing; it does not fall back to user BYOK.
- No managed inference configuration was found in the checked-in environment template.
- Do not claim MAX's managed intelligence is available or free until a provider's production terms, free allowance, rate limits, privacy, and reliability have been verified. A website hosting free tier does not pay for inference.

## Candidate zero-cost architecture

1. **Frontend — Cloudflare Pages**
   - Build the Vite app as static assets.
   - Use a `pages.dev` subdomain if available.
   - Configure same-origin `/api/*` routing only after the API runtime is ready.
2. **API — Cloudflare Workers (candidate)**
   - Create a separate Worker entrypoint instead of assuming the current `app.listen()` server can run unchanged.
   - Use Node compatibility only where verified.
   - Keep all platform secrets in server-side Worker secrets/bindings.
3. **PostgreSQL — existing Supabase project (candidate, no changes now)**
   - Preserve the existing schema and data.
   - Prototype Hyperdrive or the supported Supabase serverless connection method against a separate test database first.
   - Preserve tenant isolation, transaction semantics, restricted DB roles, and RLS. No service-role key in browser code.
4. **Orchestration and BYOK — design spike required**
   - Replace process-local global assumptions with an explicit workspace/run coordinator, likely Durable Objects or another supported queue/actor pattern.
   - Keep provider secrets volatile; do not write plaintext secrets to PostgreSQL, object storage, logs, or browser storage.
   - If an actor is evicted and volatile credentials are lost, the UI must clearly report that the provider needs reconnecting. Never show a stale connected state.
   - Make rate limits shared across instances; retain abuse protection even though K.E.Y has no plan-based usage quota.
   - Replace the infinite one-second polling loop with event/alarm/queue-driven scheduling. Prove retries, leases, cancellation, concurrency, and idempotency before release.
5. **Email — provider decision required**
   - Verify a sender identity and test delivery to external inboxes.
   - Implement single-use, expiring verification and recovery tokens, resend throttling, and session revocation after password reset.
   - Do not put mail credentials in frontend variables or Git.
6. **MAX — separate cost/reliability gate**
   - Keep MAX unavailable rather than silently charging the project or using user BYOK when no approved managed inference service exists.
   - Evaluate only services whose terms permit the intended public use and whose free limits are documented.

## Free-tier limits to design against

These limits were checked against official documentation on 2026-12-15; re-check them before launch because providers can change them.

- Cloudflare Workers Free: 100,000 requests/day and 10 ms CPU per invocation. Durable Objects Free: 100,000 requests/day and 13,000 GB-s/day; SQLite-backed storage has a 5 GB account limit. Hyperdrive Free: 100,000 database queries/day.
- Supabase Free: 500 MB database size, 5 GB egress, and projects may pause after a week of low activity. The free plan does not include automatic database backups.
- These are service limits, not a promise of unlimited global capacity or production uptime. K.E.Y must fail safely at quota boundaries and display service availability honestly.

## Required implementation spikes (in order)

1. Build and preview the static frontend on Pages without changing production DNS or deploying the live app.
2. Create a minimal Worker compatibility harness for the existing Express routes and test every Node dependency used by auth, cookies, crypto, request parsing, and PostgreSQL.
3. Prototype database transactions with the supported serverless connection method; prove `SET ROLE`, tenant context, RLS, rollback, and concurrent requests.
4. Prototype workspace-scoped orchestration and volatile BYOK credential handling with eviction/reconnect tests.
5. Replace process-local rate limiting and background polling; prove task leases, retries, cancellation, and worker recovery.
6. Verify public email delivery and implement verification/recovery.
7. Establish a documented MAX inference policy and a tested provider configuration.
8. Run the complete backend/frontend tests, build, security checks, load/abuse tests, and cross-device smoke tests.
9. Only after all gates pass, prepare a production deployment plan for explicit user approval.

## Explicit non-actions

- No production deployment or DNS change.
- No Supabase schema/data mutation or migration.
- No PR merge.
- No provider secret creation or storage.
- No paid service activation or purchase.

## Official references

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare Hyperdrive pricing: https://developers.cloudflare.com/hyperdrive/platform/pricing/
- Cloudflare Express on Workers: https://developers.cloudflare.com/workers/tutorials/deploy-an-express-app/
- Supabase connection pooling: https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits
- Supabase serverless drivers: https://supabase.com/docs/guides/database/connecting-to-postgres/serverless-drivers
- Supabase free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase pricing: https://supabase.com/pricing
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
