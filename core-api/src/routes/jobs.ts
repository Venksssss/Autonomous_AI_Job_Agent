import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { jobStatus } from '../db/schema';
import { listJobs, getJobDetail, retryScoring } from '../services/jobs';
import { regenerateMaterials } from '../services/generate';
import { addStatusNote, transitionJob } from '../services/status';
import { getSettings } from '../settings/service';
import { asyncHandler, parse } from './util';

// "saved,applied" -> ["saved", "applied"]; validated against the status enum.
const statusList = z
  .string()
  .transform((s) =>
    s
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(jobStatus.enumValues)));

const listQuery = z.object({
  status: statusList.optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  source: z.string().optional(),
  remote: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export function jobRoutes(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/jobs',
    asyncHandler(async (req, res) => {
      const q = parse(listQuery, req.query, 'query');
      res.json(
        await listJobs(ctx.db, {
          statuses: q.status,
          minScore: q.minScore,
          source: q.source,
          remote: q.remote,
          q: q.q,
          page: q.page,
          pageSize: q.pageSize,
        }),
      );
    }),
  );

  router.get(
    '/jobs/:id',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      res.json(await getJobDetail(ctx.db, id));
    }),
  );

  router.patch(
    '/jobs/:id/status',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      const body = parse(
        z.object({ status: z.enum(jobStatus.enumValues), note: z.string().max(500).optional() }),
        req.body,
        'body',
      );
      const job = await transitionJob(ctx.db, id, body.status, {
        source: 'dashboard',
        note: body.note ?? null,
        // A job restored from filtered_out no longer carries the old filter reason.
        ...(body.status === 'eligible' ? { patch: { filterReason: null } } : {}),
      });
      const { raw: _raw, ...rest } = job;
      res.json(rest);
    }),
  );

  // Clears a scoring error so the next run scores the job again.
  router.post(
    '/jobs/:id/retry-score',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      await retryScoring(ctx.db, id);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/jobs/:id/note',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      const body = parse(z.object({ note: z.string().min(1).max(500) }), req.body, 'body');
      await addStatusNote(ctx.db, id, body.note, 'dashboard');
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    '/jobs/:id/regenerate',
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id, 'id');
      const settings = await getSettings(ctx.db);
      const outcome = await regenerateMaterials(
        {
          db: ctx.db,
          llm: ctx.llm,
          ragTopK: settings.ragTopK,
          ragMinSimilarity: settings.ragMinSimilarity,
        },
        id,
      );
      res.json({ outcome });
    }),
  );

  return router;
}
