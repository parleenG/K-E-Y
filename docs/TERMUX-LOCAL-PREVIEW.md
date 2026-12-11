# K.E.Y. local preview on Android / Termux with Supabase

This runs the **cumulative K.E.Y. application** on your Android device while using the existing hosted Supabase PostgreSQL database as its shared database. Termux runs the React/Vite workspace, Express API and background worker; Supabase stores application data. This is a local preview, not a public deployment.

## What you need

- Termux from a trusted distribution.
- Node.js 20.19+ (or 22.12+) and npm 10+.
- Git and OpenSSL.
- Access to the K.E.Y. Supabase project `zlmrqkndtwykunetuvnh`.
- The Supabase database password / connection details. Use the **Session pooler** connection string in the Dashboard. Do not paste database passwords into chat or commit them.

The existing Supabase project already contains K.E.Y.'s core schema, restricted API/worker roles and RLS. The My Builds tables and grants have now been added. Chat history is also persisted in Supabase and orchestration runs retain their chat-session association. Legacy local chat history and local-only builds are imported into the workspace on sign-in. Do not create a second local database or rerun the initial schema from scratch.

Optional Whisper and OmniVoice Python services are not required for the core app.

## 1. Install Termux packages

```sh
pkg update && pkg upgrade
pkg install git nodejs-lts openssl
node --version
npm --version
```

Confirm Node is at least 20.19 and npm at least 10.

## 2. Clone the cumulative branch

```sh
git clone https://github.com/parleenG/K-E-Y.git
cd K-E-Y
git fetch origin
git checkout feat/integrated-local-preview
```

Always use this cumulative branch for the integrated preview, not an individual feature branch.

## 3. Install dependencies and configure Supabase

```sh
npm install
cp .env.example .env
chmod 600 .env
nano .env
```

In the Supabase Dashboard, open project `zlmrqkndtwykunetuvnh` and use **Connect → Session pooler**. Select the PostgreSQL connection string, copy it locally, and put it in `MIGRATION_DATABASE_URL`. Use the database administrator credentials for this one-time migration/role-bootstrap identity.

Important:
- Use **Session pooler**, not Transaction pooler. The worker intentionally assumes its restricted database role on each connection.
- Keep `DATABASE_SSL=true`.
- URL-encode special characters in passwords if you construct a URL manually.
- Never share or commit the connection string.
- Do not put the administrator connection string in `DATABASE_URL`; that is reserved for the restricted API login.

Set these additional values in the private .env file:

    NODE_ENV=development
    API_HOST=127.0.0.1
    API_PORT=4000
    WEB_ORIGIN=http://127.0.0.1:5173
    TRUST_PROXY=false
    KEY_CREDENTIAL_REDIS_URL=redis://127.0.0.1:6379
    KEY_CREDENTIAL_SESSION_TTL_SECONDS=86400

K.E.Y. no longer uses KEY_VAULT_MASTER_KEY. Provider keys are held in a volatile Redis-compatible broker with a 24-hour sliding expiry; the API and worker share this broker. Redis persistence must be disabled.

## 4. Provision restricted Supabase database logins

The Supabase schema already has the non-login roles `key_app_runtime` and `key_worker`, plus login roles `key_app_login` and `key_worker_login`. Their existing passwords are not retrievable. Rotate those two restricted login passwords intentionally and let the script write fresh connection URLs into your local `.env`:

```sh
npm run db:setup-roles -- --rotate-credentials
npm run db:smoke
```

The script uses `MIGRATION_DATABASE_URL`, preserves the Supavisor project suffix in generated login names, and does not print credentials. The API login remains restricted to app operations; the worker login assumes the separate `key_worker` role. Do not run the app as the database administrator or service role.

## 5. Verify database migrations

The connected Supabase project has the K.E.Y. core schema and additive feature tables. Migration 019 is a destructive security cutover: it marks existing providers as needs_reconnect and drops the encrypted API-key columns from provider_connections. Existing connections must be reconnected. If you previously connected real provider API keys, rotate/revoke them in their provider consoles after the cutover because old database backups or WAL archives may retain historical encrypted values. To check the repository migration runner is aligned, run:

```sh
npm run db:migrate
```

It should report no pending migrations after the branch containing migration 019 is checked out. If it reports a migration error, stop and inspect it rather than manually applying the initial schema or disabling RLS.

## 6. Start the integrated application

Open three Termux sessions.

**Session 1 — volatile Redis broker:**

Install Redis once if needed:

    pkg install redis

Start Redis with persistence disabled and keep this session running:

    redis-server --save "" --appendonly no --maxmemory-policy noeviction --slowlog-log-slower-than -1

**Session 2 — API and frontend:**

```sh
cd K-E-Y
npm run dev
```

**Session 3 — background worker:**

```sh
cd K-E-Y
npm run worker
```

Open these on the same phone:

- Workspace: http://127.0.0.1:5173
- API health: http://127.0.0.1:4000/api/v1/health

The Vite dev server listens on all interfaces for local browser access; the API remains bound to loopback.

## 7. Run local checks and test the app

```sh
npm run lint
npm run build
npm test
```

Then sign up, create a project, inspect agent and memory editing, connect a provider only when ready to use your own BYOK credential, submit a small test run, and check **My Builds** preview/export and **Usage & Cost** reporting.

A passing CI run does not prove your phone's network, Supabase credentials or local browser runtime. These steps verify those environment-specific pieces.

## Troubleshooting

- **Database connection fails:** re-copy the Session pooler string from Supabase and check `DATABASE_SSL=true`.
- **Password authentication fails after role setup:** rerun the role setup only with the migration/admin URL; rotate only when deliberately resetting both restricted login passwords.
- **Worker connection fails:** verify `KEY_WORKER_DATABASE_URL` was written and the connection uses Session pooler mode.
- **CORS error:** keep `WEB_ORIGIN=http://127.0.0.1:5173` and open the same host, not `localhost`.
- **Credential broker unavailable:** confirm Redis is running in its own Termux session, KEY_CREDENTIAL_REDIS_URL points to 127.0.0.1:6379, and Redis was started with snapshots and AOF disabled, noeviction enabled, and Redis slowlog disabled. The API and worker must connect to the same Redis instance.
- **Voice services unavailable:** optional Python voice sidecars are separate and not needed for core app preview.

## Release boundary

This is a local preview against the hosted Supabase database, not a production launch. Production needs a private TLS-enabled volatile Redis-compatible broker with snapshots, AOF and disk persistence disabled; network isolation, authentication, capacity controls, monitoring, tested database backups/restore, abuse controls, billing/email/object-storage decisions, load testing, provider entitlement checks and security/legal release review. Do not use a persistent Redis configuration for provider credentials.
