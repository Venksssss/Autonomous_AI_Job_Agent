import { loadDotEnv } from '../lib/dotenv';
import { loadEnv } from '../env';
import { createDb, type DbHandle } from '../db/client';
import { runMigrations } from '../db/migrate';
import { seedDefaults } from '../db/seed';

// `npm run db:migrate` (no argument) or `npm run db:seed` (argument "seed").
// Optional: the API applies migrations and seeds by itself on start-up.
// Needs no API keys: only DATA_DIR is used.
async function main(): Promise<void> {
  let handle: DbHandle | null = null;
  try {
    loadDotEnv();
    const env = loadEnv(process.env, { requireKeys: false });
    handle = await createDb(env.DATA_DIR);
    if (process.argv[2] === 'seed') {
      await seedDefaults(handle.db);
      console.log('Default settings and starter company boards seeded.');
    } else {
      await runMigrations(handle.db);
      await seedDefaults(handle.db);
      console.log('Migrations applied; default settings and starter company boards seeded.');
    }
  } catch (err) {
    console.error('Database command failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await handle?.close();
  }
}

void main();
