import { loadDotEnv } from '../lib/dotenv';
import { loadEnv } from '../env';
import { createContext, type AppContext } from '../context';
import { runMigrations } from '../db/migrate';
import { reindexKnowledge } from '../services/profile';

// `npm run kb:ingest`: re-embeds the resume and everything in knowledge/ (SPEC FR-3.5).
// The API must be stopped first (only one process may open the database folder). While the API
// runs, use the dashboard's "Re-index" button instead.
async function main(): Promise<void> {
  let ctx: AppContext | null = null;
  try {
    loadDotEnv();
    const env = loadEnv();
    ctx = await createContext(env);
    await runMigrations(ctx.db);
    const result = await reindexKnowledge(ctx.db, ctx.llm);
    console.log(
      `Knowledge base updated: ${result.documents} documents, ${result.chunks} chunks ` +
        `(${result.embedded} newly embedded, ${result.removed} removed).`,
    );
  } catch (err) {
    console.error('kb:ingest failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await ctx?.closeDb();
  }
}

void main();
