# K.E.Y. local preview on Android / Termux

This guide runs the **integrated K.E.Y. application** on the same Android device. It starts the React/Vite workspace, Express API, PostgreSQL-backed worker, and the My Builds preview UI. It does not deploy K.E.Y. publicly.

## What you need

- Termux installed from a trusted distribution.
- Node.js 20.19+ (or 22.12+) and npm 10+.
- Git and OpenSSL.
- A PostgreSQL database. For a fully on-device setup, install PostgreSQL in Termux; alternatively use an existing PostgreSQL/Supabase database you control.
- A migration/admin database login for the initial schema and role setup. The app itself must use the restricted API and worker logins created by the setup script.

Optional Whisper and OmniVoice Python services are **not required** to run the core app.

## 1. Install Termux packages

In Termux:

```sh
pkg update && pkg upgrade
pkg install git nodejs-lts postgresql openssl
node --version
npm --version
```

Confirm Node is at least 20.19 and npm at least 10. If your Termux repository provides a newer Node release instead of `nodejs-lts`, use that.

## 2. Start PostgreSQL (on-device option)

Initialize the database directory once:

```sh
mkdir -p "$PREFIX/var/lib/postgresql"
initdb "$PREFIX/var/lib/postgresql"
```

Start the server:

```sh
pg_ctl -D "$PREFIX/var/lib/postgresql" -l "$PREFIX/var/lib/postgresql/server.log" start
```

Create a development database and set a password for your local PostgreSQL role. Use the interactive password prompt so the password is not placed in shell history:

```sh
psql -d postgres
```

At the PostgreSQL prompt:

```sql
\password
CREATE DATABASE key_dev;
\q
```

Keep the database password private. When putting it in a PostgreSQL URL below, URL-encode special characters in the password.

If you already have a PostgreSQL/Supabase database, skip this section and use its direct PostgreSQL connection URL. The database must permit the migration role to create the schema and roles required by K.E.Y.

## 3. Get the integrated branch

```sh
git clone https://github.com/parleenG/K-E-Y.git
cd K-E-Y
git fetch origin
git checkout feat/integrated-local-preview
```

Use this cumulative branch, not one of the individual feature PR branches.

## 4. Install dependencies and configure secrets

```sh
npm install
cp .env.example .env
chmod 600 .env
```

Edit `.env` with a terminal editor such as `nano .env`. Set:

- `MIGRATION_DATABASE_URL`: the admin/migration PostgreSQL URL for `key_dev`.
- `KEY_VAULT_MASTER_KEY`: a fresh 32-byte base64 key.
- `KEY_VAULT_KEY_VERSION=env-v1`.
- `NODE_ENV=development`.
- `API_HOST=127.0.0.1`.
- `API_PORT=4000`.
- `WEB_ORIGIN=http://127.0.0.1:5173`.
- `DATABASE_SSL=false` only for a local PostgreSQL server. For hosted PostgreSQL, follow its TLS requirements and set `DATABASE_SSL=true` where required.

Generate a vault key without printing it into the terminal output:

```sh
openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'
```

Paste the generated value into `.env` as `KEY_VAULT_MASTER_KEY`. Do not commit `.env`, send it in chat, or reuse a key from another environment.

For the initial role bootstrap, set `MIGRATION_DATABASE_URL` to the migration/admin URL. Do **not** put that admin URL in `DATABASE_URL` as the app's runtime login.

## 5. Apply migrations and create restricted runtime roles

Run:

```sh
npm run db:migrate
npm run db:setup-roles
```

The role setup script creates or validates the restricted API and worker roles and writes their connection URLs into `.env` without printing passwords. It preserves existing credentials unless you explicitly request rotation. Do not run it with `--rotate-credentials` unless you intend to rotate both runtime logins.

The resulting `.env` must contain:
- `MIGRATION_DATABASE_URL` — migration identity.
- `DATABASE_URL` — restricted `key_app_login` API identity.
- `KEY_WORKER_DATABASE_URL` — restricted `key_worker_login` worker identity.
- `KEY_VAULT_MASTER_KEY` and `KEY_VAULT_KEY_VERSION` — identical for API and worker.

If the database provider does not permit role creation or the required grants, stop and provision the documented roles/permissions with that database administrator. Do not weaken row-level security or run the application as a superuser to bypass this.

## 6. Run the complete application

Open two Termux sessions (or use a terminal multiplexer).

**Session 1 — API and frontend:**

```sh
cd K-E-Y
npm run dev
```

**Session 2 — background task worker:**

```sh
cd K-E-Y
npm run worker
```

On the same Android device, open:

- Workspace: http://127.0.0.1:5173
- API health: http://127.0.0.1:4000/api/v1/health

The Vite dev server listens on all interfaces for the phone's local browser; the API remains bound to loopback. For this same-device preview, open the loopback URL above.

## 7. Validate the integrated app

From the repository root:

```sh
npm run lint
npm run build
npm test
```

Then in the browser:
1. Create an account and sign in.
2. Confirm the workspace and provider settings pages load.
3. Create a project and inspect agent/project-memory editing.
4. Connect a provider using your own BYOK credentials only when ready to test live model execution.
5. Submit a small test task and confirm the worker processes it.
6. Open **My Builds**, inspect the generated artifact preview, and test source/ZIP export.
7. Open **Usage & Cost** and confirm unavailable usage/pricing is shown as unavailable, not as zero.

A successful CI run validates the code and tests in GitHub's environment. The steps above are still required to confirm your own Termux database, credentials, network and browser runtime.

## Troubleshooting

- **API reports database not configured:** check that `.env` contains `DATABASE_URL` after `npm run db:setup-roles`.
- **Worker cannot connect:** check `KEY_WORKER_DATABASE_URL`, membership in `key_worker`, and that API and worker use the same vault key/version.
- **Database role setup fails:** the migration URL needs permission to create roles and apply grants. Do not replace runtime credentials with a superuser URL.
- **Browser cannot reach API:** keep the Vite URL at `http://127.0.0.1:5173`, API on port 4000, and `WEB_ORIGIN=http://127.0.0.1:5173`; if you change the browser host, update `WEB_ORIGIN` to match exactly.
- **Port already in use:** stop the previous process or change the port consistently in `.env` and the Vite configuration/proxy.
- **Voice controls unavailable:** core app functionality does not require the optional Python voice sidecars. Browser speech support varies by browser.

## Current release boundary

This is a local development preview, not a public production deployment. Production still needs managed secret storage and rotation, backups, monitoring, abuse controls, billing/email/object storage decisions, load testing, provider entitlement checks, and security/legal release review.
