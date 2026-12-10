import pg from 'pg';

const { Pool } = pg;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let defaultPool;

export class DatabaseConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DatabaseConfigurationError';
    this.code = 'DATABASE_NOT_CONFIGURED';
  }
}

export class WorkspaceAccessError extends Error {
  constructor() {
    super('The authenticated user does not have active access to this workspace.');
    this.name = 'WorkspaceAccessError';
    this.code = 'WORKSPACE_ACCESS_DENIED';
    this.status = 403;
  }
}

function assertUuid(value, label) {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new TypeError(label + ' must be a valid UUID.');
  }
}

function getDefaultPool() {
  if (!process.env.DATABASE_URL) {
    throw new DatabaseConfigurationError('DATABASE_URL is not configured.');
  }
  if (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'true') {
    throw new DatabaseConfigurationError('DATABASE_SSL=true is required in production.');
  }
  if (!defaultPool) {
    defaultPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      application_name: 'key-api'
    });
  }
  return defaultPool;
}

export function createDatabaseContext(pool) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool with connect() is required.');
  }

  async function withTransaction(context, operation) {
    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query(
        "SELECT set_config('key.user_id', $1, true), set_config('key.workspace_id', $2, true)",
        [context.userId, context.workspaceId || '']
      );
      const result = await operation(client);
      await client.query('COMMIT');
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        try { await client.query('ROLLBACK'); } catch {}
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async withUserTransaction(userId, operation) {
      assertUuid(userId, 'userId');
      if (typeof operation !== 'function') throw new TypeError('operation must be a function.');
      return withTransaction({ userId, workspaceId: '' }, operation);
    },

    async withWorkspaceTransaction(userId, workspaceId, operation) {
      assertUuid(userId, 'userId');
      assertUuid(workspaceId, 'workspaceId');
      if (typeof operation !== 'function') throw new TypeError('operation must be a function.');

      return withTransaction({ userId, workspaceId }, async (client) => {
        const membership = await client.query(
          'SELECT role FROM workspace_memberships WHERE workspace_id = $1 AND user_id = $2 AND status = $3 LIMIT 1',
          [workspaceId, userId, 'active']
        );
        if (membership.rowCount !== 1) throw new WorkspaceAccessError();
        return operation(client, { role: membership.rows[0].role });
      });
    }
  };
}

const defaultContext = createDatabaseContext({
  connect: () => getDefaultPool().connect()
});

export const withUserTransaction = (...args) => defaultContext.withUserTransaction(...args);
export const withWorkspaceTransaction = (...args) => defaultContext.withWorkspaceTransaction(...args);

export async function closeDatabase() {
  if (!defaultPool) return;
  const pool = defaultPool;
  defaultPool = undefined;
  await pool.end();
}
