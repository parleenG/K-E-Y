# Free public preview deployment (no purchased domain)

This is a **$0 public-preview topology**, not a production-availability guarantee. It keeps the existing Express API and PostgreSQL worker architecture intact and uses platform-provided hostnames.

## Topology

- Frontend: Cloudflare Pages Free, served at `https://<project-name>.pages.dev`.
- API: one Render Free Web Service, served at `https://<service-name>.onrender.com`.
- Database: the existing Supabase Free project.
- API routing: the Pages Function at `functions/api/[[path]].js` proxies the frontend's existing same-origin `/api/*` requests to the API service. It preserves request methods, bodies, cookies, Origin, response cookies, and streaming responses.
- Worker: stays embedded in the same Node.js process as the API so it can share the process-local BYOK credential broker.

Do not split the worker into another process or horizontally scale this topology: provider credentials and rate-limit counters are process-local.

## Cloudflare Pages settings

Connect the private GitHub repository `parleenG/K-E-Y` through Cloudflare's Git integration. Cloudflare Pages supports private GitHub repositories and creates a platform hostname for the project.

Use:

| Setting | Value |
|---|---|
| Production branch | `fix/key-production-hardening-audit` for preview validation only |
| Root directory | repository root |
| Build command | `npm install --no-audit --no-fund && npm run build` |
| Build output directory | `frontend/dist` |
| Environment variable | `KEY_API_ORIGIN=https://<service-name>.onrender.com` |

Set `KEY_API_ORIGIN` for both Preview and Production environments when using both. The Pages Function rejects missing, malformed, credential-bearing, non-HTTPS public origins and returns a non-cacheable 503 instead of guessing an API address.

Do not promote this preview branch to the production branch until the stacked release PRs have been reconciled and the exact release commit passes the full test pipeline.

## Render API settings

Create one Web Service from the same private GitHub repository.

Use:

| Setting | Value |
|---|---|
| Root directory | repository root |
| Build command | `npm install --no-audit --no-fund` |
| Start command | `npm run start` |
| Health check path | `/api/v1/health` |

Set these environment variables in Render's dashboard; never commit their values:

- `NODE_ENV=production`
- `API_HOST=0.0.0.0`
- `DATABASE_URL`: restricted API runtime login, using the Supabase Supavisor **session** pooler.
- `KEY_WORKER_DATABASE_URL`: separate restricted worker login that is a member of `key_worker`.
- `DATABASE_SSL=true`
- `WEB_ORIGIN=https://<project-name>.pages.dev`
- `TRUST_PROXY=true`
- `KEY_CREDENTIAL_SESSION_TTL_SECONDS=86400`

The service receives its listening port through Render's `PORT` environment variable. K.E.Y now prefers `PORT` and retains `API_PORT` as the local-development fallback.

Run migrations separately using the approved migration identity before exposing the service. Do not run migrations from the web-service start command. Do not put migration credentials in the frontend or Pages environment.

## Required smoke tests before sharing the URL

1. Open the Pages hostname and confirm static assets load.
2. Request `/api/v1/health` through the Pages hostname. It must return HTTP 200 with database and worker ready.
3. Register/sign in using only the currently implemented authentication flow and verify the session cookie is retained through the Pages proxy.
4. Refresh the page and verify workspace hydration and account isolation.
5. Connect a test provider key, run a small request, disconnect it, and verify the key never appears in browser storage or database rows.
6. Start a run and verify the worker processes it; test a streaming run response through the proxy.
7. Confirm no API route is accidentally served as a static HTML fallback.

Do not use real customer credentials during the first deployment smoke test.

## Free-tier limitations — disclose before inviting users

- Render Free web services spin down after 15 minutes without inbound traffic and can take about a minute to wake. Free instances can restart, have an ephemeral filesystem, cannot scale beyond one instance, and are explicitly not intended for production applications. Every restart clears K.E.Y's process-memory provider sessions and requires users to reconnect providers. The in-process worker also stops while the service is asleep.
- Supabase Free projects can pause after a week of low database activity. The Free plan does not include automatic daily backups; keep an independent backup and restore plan before storing user-critical data.
- Cloudflare Pages Free has build and usage limits. Review the current plan limits before public promotion.
- Free hosting does not make third-party model usage free. BYOK provider charges remain the user's responsibility and must be clearly disclosed.
- This architecture has no purchased domain. Users receive the `pages.dev` application hostname and `onrender.com` API hostname; the API hostname is normally hidden behind the same-origin Pages proxy.

## Release status

This topology is suitable only for a controlled preview or early beta with clear availability and data-recovery disclosures. It is **not** a certified global production deployment. Production still requires reliable always-on compute, verified authentication/recovery, backups and restore drills, abuse controls, legal review, device QA, and exact-head test evidence.

## Official platform references

- Cloudflare Pages Git integration: https://developers.cloudflare.com/pages/get-started/git-integration/
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/
- Render Free services and limitations: https://render.com/docs/free
- Supabase Free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase pricing and backup entitlements: https://supabase.com/pricing
