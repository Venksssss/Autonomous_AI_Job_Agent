import fs from 'node:fs';
import path from 'node:path';
import { loadDotEnv } from '../lib/dotenv';
import { loadEnv } from '../env';
import { createContext, type AppContext } from '../context';
import { resolveDataDir } from '../db/client';
import { runMigrations } from '../db/migrate';
import { companies } from '../db/schema';
import { FIXTURES_DIR, DEMO_OUTPUT_DIR } from '../lib/paths';
import { logger } from '../lib/logger';
import { saveResume, reindexKnowledge } from '../services/profile';
import { seedSettings, updateSettings } from '../settings/service';
import { runDailyPipeline } from '../pipeline/daily';
import { buildInsights } from '../services/insights';

// `npm run demo`: seeds demo data and runs the full pipeline once, with fixtures and FakeLLM.
// Needs no API keys. Uses its own database folder (data/demo), so your real data in DATA_DIR is
// never touched.
async function main(): Promise<void> {
  let ctx: AppContext | null = null;
  try {
    loadDotEnv();
    const env = loadEnv({ ...process.env, DEMO_MODE: 'true' });
    ctx = await createContext(env);
    console.log(`Demo database: ${resolveDataDir(env.DATA_DIR)}`);
    console.log('1/6 Applying migrations');
    await runMigrations(ctx.db);
    await seedSettings(ctx.db);
    // Fixture postings are scored by a bag-of-words fake; its similarities are lower than Gemini's.
    await updateSettings(ctx.db, { paused: false, ragMinSimilarity: 0.2 });

    console.log('2/6 Adding demo company boards');
    await ctx.db
      .insert(companies)
      .values([
        { name: 'Acme Labs', platform: 'greenhouse', boardToken: 'acmelabs' },
        { name: 'Helix Robotics', platform: 'lever', boardToken: 'helixrobotics' },
        { name: 'Vector Labs', platform: 'ashby', boardToken: 'vectorlabs' },
      ])
      .onConflictDoNothing();

    console.log('3/6 Loading the demo resume and knowledge base');
    const resume = fs.readFileSync(path.join(FIXTURES_DIR, 'demo-resume.md'), 'utf8');
    await saveResume(ctx.db, ctx.llm, resume);
    const kb = await reindexKnowledge(ctx.db, ctx.llm);
    console.log(`    ${kb.documents} documents, ${kb.chunks} chunks`);

    console.log('4/6 Running the daily pipeline (ingest, filter, score, generate, digest)');
    const summary = await runDailyPipeline(ctx, { sendWeekly: true });
    for (const [source, counts] of Object.entries(summary.ingested)) {
      console.log(
        `    ${source.padEnd(10)} fetched ${counts.fetched}, new ${counts.new}, duplicate ${counts.duplicate}, invalid ${counts.invalid}, failed ${counts.failed}`,
      );
    }
    console.log(
      `    eligible ${summary.eligible}, filtered out ${summary.filteredOut}, scored ${summary.scored}, cover letters ${summary.generated}`,
    );
    console.log(`    digest messages sent: ${summary.digestSent}`);
    if (summary.errors.length) console.log(`    errors: ${summary.errors.join(' | ')}`);

    console.log('5/6 Insights');
    const insights = await buildInsights(ctx.db);
    console.log(`    funnel: ${insights.funnel.map((f) => `${f.stage} ${f.count}`).join(' → ')}`);

    console.log('6/6 Output');
    fs.mkdirSync(DEMO_OUTPUT_DIR, { recursive: true });
    const report = path.join(DEMO_OUTPUT_DIR, 'last-run.json');
    fs.writeFileSync(report, JSON.stringify({ summary, insights }, null, 2));
    console.log(`    Telegram messages: ${path.join(DEMO_OUTPUT_DIR, 'telegram.log')}`);
    console.log(`    Run report: ${report}`);
    console.log(
      '\nDemo finished. To browse it in the dashboard, set DEMO_MODE=true in .env, run "npm run dev", ' +
        'and open http://127.0.0.1:5173. Set DEMO_MODE=false again for your real data.',
    );
  } catch (err) {
    logger.error({ reason: err instanceof Error ? err.message : String(err) }, 'demo failed');
    console.error('\nDemo failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await ctx?.closeDb();
  }
}

void main();
