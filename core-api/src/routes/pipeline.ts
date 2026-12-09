import { Router } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { AppContext } from '../context';
import { runs } from '../db/schema';
import { escapeHtml } from '../lib/html';
import {
  addRunCounts,
  addRunErrors,
  finishRun,
  setRunCount,
  startRun,
  listRuns,
} from '../services/runs';
import { filterNewJobs } from '../services/filter';
import { scoreEligibleJobs } from '../services/score';
import { generateMaterials } from '../services/generate';
import { sendDailyDigest } from '../services/digest';
import { sendWeeklySummary } from '../services/insights';
import { ingestSource } from '../services/ingest';
import { getSettings, isPaused } from '../settings/service';
import { SOURCE_IDS, type SourceId } from '../sources/types';
import { hasResume, NO_RESUME_MESSAGE } from '../services/profile';
import { AppError } from '../lib/errors';
import { asyncHandler, parse } from './util';
import { enabledSources } from '../env';

// Endpoints called by n8n (WF-1 to WF-4) and by the dashboard's "Run now" buttons.
const runIdQuery = z.object({ runId: z.string().uuid().optional() });

async function readRunBudget(ctx: AppContext, runId: string | undefined): Promise<number | null> {
  if (!runId) return null;
  const [row] = await ctx.db.select().from(runs).where(eq(runs.id, runId));
  return Number((row?.counts as Record<string, unknown> | undefined)?.scoring_attempted ?? 0);
}

export function pipelineRoutes(ctx: AppContext): Router {
  const router = Router();

  // Resume first: collecting, filtering, scoring and generating are refused until one exists.
  router.use(['/ingest', '/filter', '/score', '/generate'], async (_req, _res, next) => {
    try {
      if (!(await hasResume(ctx.db))) throw new AppError(409, 'NO_RESUME', NO_RESUME_MESSAGE);
      next();
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/settings/paused',
    asyncHandler(async (_req, res) => {
      res.json({ paused: await isPaused(ctx.db) });
    }),
  );

  router.post(
    '/runs',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ workflow: z.string().min(1).max(64) }), req.body, 'body');
      const run = await startRun(ctx.db, body.workflow);
      res.status(201).json({ runId: run.id, workflow: run.workflow, startedAt: run.startedAt });
    }),
  );

  router.patch(
    '/runs/:id',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      const body = parse(
        z.object({
          counts: z.record(z.string(), z.unknown()).optional(),
          errors: z.array(z.string()).optional(),
        }),
        req.body,
        'body',
      );
      for (const [key, value] of Object.entries(body.counts ?? {}))
        await setRunCount(ctx.db, id, key, value);
      const run = await finishRun(ctx.db, id, body.errors ?? []);
      res.json(run);
    }),
  );

  router.get(
    '/runs',
    asyncHandler(async (req, res) => {
      const limit = parse(
        z.coerce.number().int().min(1).max(100).default(20),
        req.query.limit,
        'limit',
      );
      res.json({ items: await listRuns(ctx.db, limit) });
    }),
  );

  const ingestOne = async (source: SourceId, runId: string | undefined) => {
    const settings = await getSettings(ctx.db);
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
    if (runId) {
      await setRunCount(ctx.db, runId, `ingest_${source}`, result.counts);
      await addRunErrors(ctx.db, runId, result.errors);
    }
    return result;
  };

  // Every source in ENABLED_SOURCES, one after another (n8n WF-1 and WF-5 call this).
  router.post(
    '/ingest',
    asyncHandler(async (req, res) => {
      const query = parse(runIdQuery, req.query, 'query');
      const results: Record<string, unknown> = {};
      for (const source of enabledSources(ctx.env) as SourceId[]) {
        results[source] = await ingestOne(source, query.runId);
      }
      res.json({ sources: results });
    }),
  );

  router.post(
    '/ingest/:source',
    asyncHandler(async (req, res) => {
      const source = parse(z.enum(SOURCE_IDS), req.params.source, 'source');
      const query = parse(runIdQuery, req.query, 'query');
      // A source left out of ENABLED_SOURCES is skipped, not reported as a failure.
      if (!enabledSources(ctx.env).includes(source)) {
        res.json({
          source,
          skipped: true,
          reason: 'not in ENABLED_SOURCES',
          counts: { fetched: 0, new: 0, duplicate: 0, invalid: 0, failed: 0 },
          errors: [],
        });
        return;
      }
      res.json(await ingestOne(source as SourceId, query.runId));
    }),
  );

  router.post(
    '/filter',
    asyncHandler(async (req, res) => {
      const query = parse(runIdQuery, req.query, 'query');
      const settings = await getSettings(ctx.db);
      const result = await filterNewJobs(ctx.db, settings);
      if (query.runId) await setRunCount(ctx.db, query.runId, 'filter', result);
      res.json(result);
    }),
  );

  router.post(
    '/score',
    asyncHandler(async (req, res) => {
      // Without ?limit, scores until the run's budget (maxScoresPerRun) is spent or nothing is
      // left, in batches of 10. One call is enough for a whole run.
      const query = parse(
        runIdQuery.extend({ limit: z.coerce.number().int().min(1).max(500).optional() }),
        req.query,
        'query',
      );
      const settings = await getSettings(ctx.db);
      const used = (await readRunBudget(ctx, query.runId)) ?? 0;
      const budget = Math.max(0, settings.maxScoresPerRun - used);
      const target = Math.min(query.limit ?? budget, budget);
      const tried = new Set<string>();
      const total = { attempted: 0, scored: 0, failed: 0, remaining: 0, rateLimited: false };
      const errors: string[] = [];
      do {
        const result = await scoreEligibleJobs(ctx.db, ctx.llm, {
          limit: Math.min(10, target - total.attempted),
          attemptBudget: target - total.attempted,
          exclude: tried,
        });
        total.attempted += result.attempted;
        total.scored += result.scored;
        total.failed += result.failed;
        total.remaining = result.remaining;
        total.rateLimited = result.rateLimited;
        errors.push(...result.errors);
        if (result.rateLimited || result.attempted === 0 || result.remaining === 0) break;
      } while (total.attempted < target);
      if (query.runId) {
        await addRunCounts(ctx.db, query.runId, {
          scoring_attempted: total.attempted,
          scored: total.scored,
          scoring_failed: total.failed,
        });
        await addRunErrors(ctx.db, query.runId, errors);
      }
      res.json({
        scored: total.scored,
        failed: total.failed,
        remaining: total.remaining,
        rateLimited: total.rateLimited,
      });
    }),
  );

  router.post(
    '/generate',
    asyncHandler(async (req, res) => {
      const query = parse(runIdQuery, req.query, 'query');
      const settings = await getSettings(ctx.db);
      const result = await generateMaterials({
        db: ctx.db,
        llm: ctx.llm,
        ragTopK: settings.ragTopK,
        ragMinSimilarity: settings.ragMinSimilarity,
        generateThreshold: settings.generateThreshold,
      });
      if (query.runId) {
        await addRunCounts(ctx.db, query.runId, {
          generated: result.generated,
          generation_failed: result.failed,
        });
        await addRunErrors(ctx.db, query.runId, result.errors);
      }
      res.json(result);
    }),
  );

  router.post(
    '/digest/send',
    asyncHandler(async (req, res) => {
      const query = parse(runIdQuery, req.query, 'query');
      const settings = await getSettings(ctx.db);
      const result = await sendDailyDigest({ db: ctx.db, notifier: ctx.notifier, settings });
      if (query.runId) await addRunCounts(ctx.db, query.runId, { digest_sent: result.sent });
      res.json(result);
    }),
  );

  router.post(
    '/summary/weekly/send',
    asyncHandler(async (_req, res) => {
      const data = await sendWeeklySummary({ db: ctx.db, notifier: ctx.notifier });
      res.json(data);
    }),
  );

  router.post(
    '/notify/error',
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          workflow: z.string(),
          node: z.string().default('unknown'),
          message: z.string().default(''),
        }),
        req.body,
        'body',
      );
      await ctx.notifier.sendMessage({
        text: `⚠ <b>${escapeHtml(body.workflow)}</b> failed at <i>${escapeHtml(body.node)}</i>: ${escapeHtml(body.message.slice(0, 500))}`,
      });
      res.json({ sent: true });
    }),
  );

  return router;
}
