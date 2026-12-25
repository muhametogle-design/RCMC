import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';
import { config, ensureStorageDirs } from '../config.js';
import { assertRuntimeLeastPrivilege, ensureRuntimeRole, inspectRuntimeRole } from './runtimeRole.js';

const { Pool, Client } = pg;

let pool: pg.Pool | null = null;
/** Owner/migration connection. Used only for DDL, seeding, backups and role bootstrap. */
let ownerPool: pg.Pool | null = null;
let databaseName = '';
let runtimeRoleActive = false;
let runtimeProfile: import('./runtimeRole.js').RuntimeRoleInfo | null = null;
let embeddedPort = config.embeddedPg.port;
let embeddedInstance: { stop: () => Promise<void> } | null = null;
let usingEmbedded = false;

async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function findAvailablePort(preferred: number): Promise<number> {
  for (let p = preferred; p < preferred + 40; p++) {
    if (await isPortAvailable(p)) {
      return p;
    }
  }
  throw new Error(`No available local PostgreSQL port near ${preferred}`);
}

export async function initDatabase(): Promise<{ mode: 'external' | 'embedded'; version: string }> {
  ensureStorageDirs();

  if (config.databaseUrl) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
    });
    ownerPool = pool;
    try {
      const parsed = new URL(config.databaseUrl);
      databaseName = parsed.pathname.replace(/^\//, '') || 'postgres';
    } catch {
      databaseName = 'postgres';
    }
    const verRes = await pool.query('SELECT version()');
    return { mode: 'external', version: verRes.rows[0].version };
  }

  // Boot genuine native PostgreSQL 16.16 via embedded-postgres
  fs.mkdirSync(config.embeddedPg.dataDir, { recursive: true, mode: 0o700 });
  const pidFile = path.join(config.embeddedPg.dataDir, 'postmaster.pid');
  const isInitialized = fs.existsSync(path.join(config.embeddedPg.dataDir, 'PG_VERSION'));

  // Clean stale pid file if no postgres is listening on preferred port
  let port = config.embeddedPg.port;
  const preferredAvailable = await isPortAvailable(port);
  if (!preferredAvailable) {
    // Check if it's our own already-running cluster (e.g. tsx watch reload)
    try {
      const probe = new Client({
        host: '127.0.0.1',
        port,
        user: config.embeddedPg.user,
        password: config.embeddedPg.password,
        database: config.embeddedPg.database,
      });
      await probe.connect();
      const ver = await probe.query('SELECT version()');
      await probe.end();
      pool = new Pool({
        host: '127.0.0.1',
        port,
        user: config.embeddedPg.user,
        password: config.embeddedPg.password,
        database: config.embeddedPg.database,
        max: 20,
      });
      ownerPool = pool;
      databaseName = config.embeddedPg.database;
      return { mode: 'embedded', version: ver.rows[0].version };
    } catch {
      port = await findAvailablePort(config.embeddedPg.port + 1);
    }
  } else if (fs.existsSync(pidFile)) {
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore if already removed
    }
  }

  const mod = await import('embedded-postgres');
  const EmbeddedPostgresCtor = (mod.default || mod) as new (opts: Record<string, unknown>) => {
    initialise: () => Promise<void>;
    start: () => Promise<void>;
    createDatabase: (name: string, owner?: string, template?: string, encoding?: string) => Promise<void>;
    stop: () => Promise<void>;
  };

  const instance = new EmbeddedPostgresCtor({
    databaseDir: config.embeddedPg.dataDir,
    user: config.embeddedPg.user,
    password: config.embeddedPg.password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C.UTF-8'],
  });

  if (!isInitialized) {
    await instance.initialise();
  }
  await instance.start();
  embeddedPort = port;

  // Ensure target UTF-8 database exists
  const adminClient = new Client({
    host: '127.0.0.1',
    port,
    user: config.embeddedPg.user,
    password: config.embeddedPg.password,
    database: 'postgres',
  });
  await adminClient.connect();
  const dbCheck = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    config.embeddedPg.database,
  ]);
  if (dbCheck.rowCount === 0) {
    await adminClient.query(`CREATE DATABASE ${config.embeddedPg.database} ENCODING 'UTF8' TEMPLATE template0`);
  }
  await adminClient.end();

  embeddedInstance = instance;
  usingEmbedded = true;

  pool = new Pool({
    host: '127.0.0.1',
    port,
    user: config.embeddedPg.user,
    password: config.embeddedPg.password,
    database: config.embeddedPg.database,
    max: 20,
    idleTimeoutMillis: 30000,
  });
  ownerPool = pool;
  databaseName = config.embeddedPg.database;
  pool.on('error', (err) => console.warn('[RCMS] Idle database client error:', err.message));

  const verRes = await pool.query('SELECT version()');
  return { mode: 'embedded', version: verRes.rows[0].version };
}

export function getPool(): pg.Pool {
  if (!pool) {
    throw new Error('Database pool has not been initialized. Call initDatabase() first.');
  }
  return pool;
}

/**
 * Owner connection for maintenance tasks only: migrations, seed, backups, restore drills and
 * runtime-role bootstrap. Application request handlers must never use this pool.
 */
export function getOwnerPool(): pg.Pool {
  if (!ownerPool) {
    throw new Error('Owner database pool has not been initialized. Call initDatabase() first.');
  }
  return ownerPool;
}

export function getDatabaseName(): string {
  return databaseName;
}

export function isRuntimeRoleActive(): boolean {
  return runtimeRoleActive;
}

/**
 * Swap the shared application pool from the owner account to the dedicated least-privilege
 * runtime role. Called once at startup AFTER migrations and seeding have completed, so DDL
 * never runs with the restricted role. Returns the privilege profile of the new connection.
 */
export async function activateRuntimeRole(): Promise<ReturnType<typeof inspectRuntimeRole>> {
  if (!ownerPool || !pool) {
    throw new Error('Database must be initialized before activating the runtime role.');
  }
  if (!config.database.enableRuntimeRole) {
    console.warn('[RCMS] Runtime least-privilege role disabled via RCMS_DISABLE_RUNTIME_ROLE=true.');
    runtimeProfile = await inspectRuntimeRole(pool);
    return runtimeProfile;
  }
  const role = await ensureRuntimeRole(ownerPool, databaseName || 'postgres');

  let runtime: pg.Pool;
  if (config.database.runtimeUrl) {
    runtime = new Pool({ connectionString: config.database.runtimeUrl, max: 20, idleTimeoutMillis: 30000 });
  } else if (config.databaseUrl) {
    // External database without an explicit runtime URL: production must supply one.
    if (config.env === 'production') {
      throw new Error(
        'RCMS_RUNTIME_DATABASE_URL is required in production: DATABASE_URL points at the owner account, and the application must not connect as owner.'
      );
    }
    console.warn('[RCMS] RCMS_RUNTIME_DATABASE_URL not set — keeping DATABASE_URL connection (development only).');
    runtimeProfile = await inspectRuntimeRole(pool);
    return runtimeProfile;
  } else {
    runtime = new Pool({
      host: '127.0.0.1',
      port: embeddedPort,
      user: role,
      password: config.database.runtimePassword,
      database: databaseName || config.embeddedPg.database,
      max: 20,
      idleTimeoutMillis: 30000,
    });
  }

  runtime.on('error', (err) => console.warn('[RCMS] Idle runtime client error:', err.message));
  await runtime.query('SELECT 1');
  pool = runtime;
  runtimeRoleActive = true;
  // The owner pool stays open for explicit maintenance operations only (never request
  // handlers); it is closed on shutdown.
  const info = await assertRuntimeLeastPrivilege(runtime);
  runtimeProfile = info;
  console.log(`[RCMS] Runtime least-privilege role active: ${info.role} (superuser=${info.superuser}, ownsTables=${info.tableOwner})`);
  return info;
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (ownerPool) {
    await ownerPool.end().catch(() => undefined);
    ownerPool = null;
  }
  runtimeRoleActive = false;
  runtimeProfile = null;
  if (embeddedInstance && usingEmbedded) {
    try {
      await embeddedInstance.stop();
    } catch {
      // ignore shutdown errors
    }
    embeddedInstance = null;
    usingEmbedded = false;
  }
}

/** Least-privilege profile of the live application connection (null before activation). */
export function getRuntimeProfile(): import('./runtimeRole.js').RuntimeRoleInfo | null {
  return runtimeProfile;
}
