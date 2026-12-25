import { config } from './config.js';
import { initDatabase, closeDatabase, activateRuntimeRole } from './db/postgres.js';
import { runMigrations } from './db/migrate.js';
import { seedDemoDataIfEmpty, assertNoDemoDataInProduction } from './db/seed.js';
import { createApp } from './app.js';
import { verifyAuditChain } from './security/audit.js';
import { enforceEnvironment } from './security/envValidation.js';
import { antivirusStatus } from './security/antivirus.js';

async function main(): Promise<void> {
  // Refuse to start in production with demo secrets, insecure cookies or owner DB access.
  enforceEnvironment();
  const dbInfo = await initDatabase();
  console.log(`[RCMS] PostgreSQL connected (${dbInfo.mode}): ${dbInfo.version}`);

  await runMigrations();
  console.log('[RCMS] Database migrations applied.');

  const seed = await seedDemoDataIfEmpty();
  console.log(`[RCMS] Demo seed: ${seed.seeded ? 'seeded' : 'already present'} — ${seed.reason}`);
  await assertNoDemoDataInProduction();

  // Hand the application over to the least-privilege runtime role. DDL above ran as owner.
  await activateRuntimeRole();

  const chain = await verifyAuditChain().catch(() => null);
  if (chain) {
    console.log(`[RCMS] Audit hash chain: ${chain.valid ? 'VALID' : 'BROKEN'} (${chain.verifiedEntries}/${chain.totalEntries} entries)`);
  }

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    console.log(`[RCMS] Regional Court Management System listening on http://${config.host}:${config.port} (env: ${config.env})`);
    if (config.demoMode) {
      console.log('[RCMS] DEMO DATA mode — all seeded records are fictitious demonstration data.');
    } else {
      console.log('[RCMS] DEMO DATA disabled — only provisioned staging/production records are served.');
    }
    const av = antivirusStatus();
    console.log(`[RCMS] Antivirus: ${av.note}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[RCMS] Received ${signal}, shutting down...`);
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch(async (err) => {
  console.error('[RCMS] Fatal startup error:', err);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
