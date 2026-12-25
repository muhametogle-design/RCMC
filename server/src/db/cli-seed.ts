import { initDatabase, closeDatabase } from './postgres.js';
import { runMigrations } from './migrate.js';
import { seedDemoDataIfEmpty } from './seed.js';

async function main() {
  await initDatabase();
  await runMigrations();
  const res = await seedDemoDataIfEmpty();
  console.log('[RCMS DB] Seed result:', res);
  await closeDatabase();
}

main().catch(async (err) => {
  console.error('[RCMS DB] Seed failed:', err);
  await closeDatabase();
  process.exit(1);
});
