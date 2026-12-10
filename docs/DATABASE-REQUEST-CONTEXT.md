# Database request context

The API database helper now provides transaction-scoped user and workspace context.

Use withWorkspaceTransaction only after authenticating the session:

- It validates both UUIDs.
- It starts a database transaction.
- It sets key.user_id and key.workspace_id with transaction-local set_config.
- It confirms the user has an active membership in that workspace.
- It runs the supplied query callback and commits, or rolls back on error.
- It releases the connection so transaction-local context cannot leak to the next request.

Use withUserTransaction for account/session operations that do not yet have a selected workspace. The helper sets an empty workspace context so workspace-scoped RLS policies remain closed.

Example:

const result = await withWorkspaceTransaction(userId, workspaceId, async (db, membership) => {
  return db.query('SELECT id, name FROM projects ORDER BY updated_at DESC');
});

Never use a connection from the pool for tenant-owned queries without one of these transaction contexts. Route handlers must still enforce role permissions; membership alone is not proof that a member may perform every action.

CI now tests the helper using a non-superuser, non-BYPASSRLS PostgreSQL role and verifies that a user cannot read or write another workspace's rows.
