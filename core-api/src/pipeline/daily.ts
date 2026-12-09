import type { AppContext } from '../context';
import { AppError, errorMessage } from '../lib/errors';
import { formatRunSummary } from '../telegram/format';
import { logger } from '../lib/logger';
import { enabledSources } from '../env';
import { filterNewJobs } from '../services/filter';
import { sendDailyDigest } from '../services/digest';
import { generateMaterials } from '../services/generate';
import { ingestSource } from '../services/ingest';
import { scoreEligibleJobs } from '../services/score';
import { addRunCounts, finishRun, setRunCount, startRun } from '../services/runs';
import { sendWeeklySummary } from '../services/insights';
import { hasResume, NO_RESUME_MESSAGE } from '../services/profile';
import { getSettings } from '../settings/service';
import type { SourceId } from '../sources/types';

export interface PipelineSummary {
  runId: string;
  ingested: Record<
    string,
    { fetched: number; new: number; duplicate: number; invalid: number; failed: number }
  >;
  eligible: number;
  filteredOut: number;
  scored: number;
  generated: number;
  digestSent: number;
  errors: string[];
  // Set when Gemini's quota ran out; generation is skipped for the rest of the run.
  rateLimited?: boolean;
  // How many batches of jobs were analysed (a Telegram update goes out after each).
  batches?: number;
}

// Same steps as WF-1 and WF-2 in n8n, run in-process. Used by the built-in scheduler, the
// dashboard's "Run now" button, `npm run demo` and the tests.
// Each step tolerates failures in the step before it: a broken source never stops the run.
export async function runDailyPipeline(
  ctx: AppContext,
  options: { sendDigest?: boolean; sendWeekly?: boolean; maxScoreBatches?: number } = {},
): Promise<PipelineSummary> {
  const run = await startRun(ctx.db, 'daily_pipeline');
  const settings = await getSettings(ctx.db);
  const summary: PipelineSummary = {
    runId: run.id,
    ingested: {},
    eligible: 0,
    filteredOut: 0,
    scored: 0,
    generated: 0,
    digestSent: 0,
    errors: [],
  };
  if (settings.paused) {
    await finishRun(ctx.db, run.id, ['paused: scheduled run skipped']);
    return summary;
  }
  // Resume first: without it nothing is collected, scored or sent.
  if (!(await hasResume(ctx.db))) {
    summary.errors.push(NO_RESUME_MESSAGE);
    await finishRun(ctx.db, run.id, summary.errors);
    return summary;
  }

  try {
    await runSteps(ctx, run.id, settings, options, summary);
  } catch (err) {
    // Steps record their own failures; this only catches a bug in the bookkeeping itself.
    summary.errors.push(`pipeline: ${errorMessage(err)}`);
  } finally {
    // A run is always closed, even when a step failed, so the dashboard never shows it stuck.
    await finishRun(ctx.db, run.id, summary.errors.slice(0, 100)).catch((err: unknown) =>
      logger.error({ runId: run.id, reason: errorMessage(err) }, 'could not close run'),
    );
  }
  logger.info(
    {
      runId: run.id,
      scored: summary.scored,
      generated: summary.generated,
      digestSent: summary.digestSent,
      errors: summary.errors.length,
    },
    'daily pipeline finished',
  );
  return summary;
}

// Runs one step; a failure is recorded and the next step still runs.
async function step(summary: PipelineSummary, name: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    const message = `${name}: ${errorMessage(err)}`;
    summary.errors.push(message);
    logger.warn({ step: name, reason: errorMessage(err) }, 'pipeline step failed');
  }
}

// Analyses up to maxScoresPerRun jobs, batchSize at a time. After each batch the cover letters
// for that batch are written and a Telegram update goes out, so matches arrive while the run is
// still going instead of all at the end. A closing line says how the run went.
async function analyseInBatches(
  ctx: AppContext,
  runId: string,
  settings: Awaited<ReturnType<typeof getSettings>>,
  options: { sendDigest?: boolean; maxScoreBatches?: number },
  summary: PipelineSummary,
): Promise<void> {
  const send = options.sendDigest ?? true;
  const budget = settings.maxScoresPerRun;
  const maxBatches = options.maxScoreBatches ?? Math.ceil(budget / settings.batchSize) + 1;
  const places = settings.allowedLocations.filter(
    (p) => !['remote', 'india'].includes(p.toLowerCase()),
  );
  const tried = new Set<string>();
  let attempted = 0;
  let batchNo = 0;
  let matches = 0;
  let waiting = 0;
  let noResume = false;
  await setRunCount(ctx.db, runId, 'budget', budget);

  while (attempted < budget && batchNo < maxBatches) {
    let scored: Awaited<ReturnType<typeof scoreEligibleJobs>> | null = null;
    await step(summary, 'score', async () => {
      try {
        scored = await scoreEligibleJobs(ctx.db, ctx.llm, {
          limit: settings.batchSize,
          attemptBudget: Math.min(settings.batchSize, budget - attempted),
          exclude: tried,
          keywords: settings.keywords,
          preferredPlaces: places,
        });
      } catch (err) {
        if (err instanceof AppError && err.code === 'NO_RESUME') noResume = true;
        throw err;
      }
    });
    if (!scored) break;
    const batch = scored as Awaited<ReturnType<typeof scoreEligibleJobs>>;
    if (batch.attempted === 0) break;
    batchNo += 1;
    attempted += batch.attempted;
    waiting = batch.remaining;
    summary.scored += batch.scored;
    summary.batches = batchNo;
    summary.errors.push(...batch.errors);
    await addRunCounts(ctx.db, runId, {
      scoring_attempted: batch.attempted,
      scored: batch.scored,
      batches: 1,
    });

    if (batch.scoredIds.length > 0) {
      if (!batch.rateLimited) {
        await step(summary, 'generate', async () => {
          const generation = await generateMaterials({
            db: ctx.db,
            llm: ctx.llm,
            ragTopK: settings.ragTopK,
            ragMinSimilarity: settings.ragMinSimilarity,
            generateThreshold: settings.generateThreshold,
            jobIds: batch.scoredIds,
          });
          summary.generated += generation.generated;
          summary.errors.push(...generation.errors);
          await addRunCounts(ctx.db, runId, { generated: generation.generated });
        });
      }
      if (send) {
        await step(summary, 'digest', async () => {
          const digest = await sendDailyDigest({
            db: ctx.db,
            notifier: ctx.notifier,
            settings,
            jobIds: batch.scoredIds,
            batch: { index: batchNo, analysedSoFar: attempted, budget },
          });
          summary.digestSent += digest.sent;
          matches += digest.sent;
          await addRunCounts(ctx.db, runId, { digest_sent: digest.sent });
        });
      }
    }

    if (batch.rateLimited) {
      summary.rateLimited = true;
      summary.errors.push('score: AI model rate limit reached; the rest waits for the next run');
      break;
    }
    if (batch.remaining === 0) break;
  }

  if (send) {
    await step(summary, 'summary', async () => {
      await ctx.notifier.sendMessage({
        text: formatRunSummary({
          analysed: attempted,
          matches,
          waiting,
          rateLimited: Boolean(summary.rateLimited),
          noResume,
        }),
      });
    });
  }
}

async function runSteps(
  ctx: AppContext,
  runId: string,
  settings: Awaited<ReturnType<typeof getSettings>>,
  options: { sendDigest?: boolean; sendWeekly?: boolean; maxScoreBatches?: number },
  summary: PipelineSummary,
): Promise<void> {
  const run = { id: runId };
  for (const source of enabledSources(ctx.env) as SourceId[]) {
    try {
      const result = await ingestSource(
        {
          db: ctx.db,
          http: ctx.http,
          settings,
          keys: ctx.sourceKeys,
          boardDelayMs: ctx.demo ? 0 : 1000,
        },
        source,
      );
      summary.ingested[source] = result.counts;
      await setRunCount(ctx.db, run.id, `ingest_${source}`, result.counts);
      summary.errors.push(...result.errors);
    } catch (err) {
      summary.errors.push(`ingest ${source}: ${errorMessage(err)}`);
    }
  }

  await step(summary, 'filter', async () => {
    const filter = await filterNewJobs(ctx.db, settings);
    summary.eligible = filter.eligible;
    summary.filteredOut = filter.filteredOut;
    await setRunCount(ctx.db, run.id, 'filter', filter);
  });

  await analyseInBatches(ctx, run.id, settings, options, summary);

  if (options.sendWeekly) {
    await step(summary, 'weekly summary', async () => {
      await sendWeeklySummary({ db: ctx.db, notifier: ctx.notifier });
    });
  }
}
