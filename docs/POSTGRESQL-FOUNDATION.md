# PostgreSQL foundation

KEY now has a versioned PostgreSQL schema and migration runner.

## Included data model

- Accounts and revocable hashed sessions.
- Workspaces and memberships.
- Provider connections with envelope-encryption storage fields.
- Projects and configurable agents.
- Runs, task DAG dependencies, and append-only run events.
- Scoped memory records with retention timestamps.
- Workspace audit records.

## Tenant isolation

The migration enables and forces PostgreSQL row-level security on user, session, workspace, membership, and workspace-owned tables. The API must execute database work inside a transaction and set both values using parameterized transaction-local set_config calls:

SELECT set_config('key.user_id', $1, true);
SELECT set_config('key.workspace_id', $2, true);

Never trust a workspace ID supplied by the browser without checking the authenticated user's active membership. RLS is defense in depth; route-level authorization and role checks are still required. The runtime database role must not have BYPASSRLS and should not own the protected tables.

## Migrations

Set DATABASE_URL. For production, also set DATABASE_SSL=true so PostgreSQL TLS certificate validation is enabled. Then run npm run db:migrate.

Migrations are ordered, recorded in schema_migrations, serialized with a PostgreSQL advisory lock, and applied transactionally. The schema has not been applied to a live database in this repository yet.

## Important limits

This commit does not implement account signup/sign-in, session issuance, workspace creation, the database request context helper, provider-key encryption/decryption, or CRUD routes. Those are next layers and must use the schema's tenant boundaries rather than bypass them.
