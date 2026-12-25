import { initDatabase, closeDatabase } from './postgres.js';
import { runMigrations } from './migrate.js';

async function main() {
  const info = await initDatabase();
  console.log(`[RCMS DB] Connected (${info.mode}): ${info.version}`);
  await runMigrations();
  console.log('[RCMS DB] Migrations applied successfully.');
  await closeDatabase();
}

main().catch(async (err) => {
  console.error('[RCMS DB] Migration failed:', err);
  await closeDatabase();
  process.exit(1);
});
