import { Router } from 'express';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { AppContext } from '../context';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { addManualChunk, deleteChunk, listChunks } from '../rag/knowledge';
import { extractPdfText } from '../rag/pdf';
import { addCompany, deleteCompany, listCompanies } from '../services/companies';
import { buildInsights } from '../services/insights';
import {
  getProfile,
  hasResume,
  NO_RESUME_MESSAGE,
  reindexKnowledge,
  saveResume,
} from '../services/profile';
import { listRuns } from '../services/runs';
import { getSettings, updateSettings } from '../settings/service';
import { SettingsSchema } from '../settings/schema';
import { asyncHandler, parse } from './util';
import { WORKFLOWS, type WorkflowRunner } from '../pipeline/workflows';

async function pingN8n(url: string): Promise<'ok' | 'unreachable'> {
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok ? 'ok' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export function adminRoutes(ctx: AppContext, runner: WorkflowRunner): Router {
  const router = Router();

  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      let db: 'ok' | 'error' = 'ok';
      try {
        await ctx.db.execute(sql`select 1`);
      } catch (err) {
        db = 'error';
        logger.error(
          { reason: err instanceof Error ? err.message : String(err) },
          'health: database check failed',
        );
      }
      const usesN8n = !ctx.demo && ctx.env.SCHEDULER === 'n8n';
      const n8n = usesN8n ? await pingN8n(ctx.env.N8N_INTERNAL_URL) : 'not used';
      const telegram = ctx.demo
        ? 'skipped (demo mode)'
        : ctx.telegram === 'ready'
          ? 'configured'
          : ctx.telegram === 'setup'
            ? 'needs TELEGRAM_CHAT_ID (send /start to the bot)'
            : 'not configured';
      const scheduler = ctx.demo ? 'off (demo mode)' : ctx.env.SCHEDULER;
      res.status(db === 'ok' ? 200 : 503).json({
        status: db === 'ok' ? 'OK' : 'DEGRADED',
        db,
        n8n,
        telegram,
        scheduler,
        running: runner.active,
        demo: ctx.demo,
      });
    }),
  );

  router.get(
    '/settings',
    asyncHandler(async (_req, res) => {
      res.json(await getSettings(ctx.db));
    }),
  );

  router.put(
    '/settings',
    asyncHandler(async (req, res) => {
      const patch = parse(SettingsSchema.partial(), req.body, 'body');
      res.json(await updateSettings(ctx.db, patch));
    }),
  );

  router.post(
    '/workflows/:name/run',
    asyncHandler(async (req, res) => {
      const name = parse(z.enum(WORKFLOWS), req.params.name, 'workflow');
      if (name === 'daily_pipeline' && !(await hasResume(ctx.db)))
        throw new AppError(409, 'NO_RESUME', NO_RESUME_MESSAGE);
      if (!ctx.demo && ctx.env.SCHEDULER === 'n8n') {
        const url = `${ctx.env.N8N_INTERNAL_URL.replace(/\/$/, '')}/webhook/run/${name}`;
        try {
          const response = await fetch(url, {
            method: 'POST',
            signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) throw new AppError(502, 'N8N_ERROR', `n8n answered ${response.status}`);
        } catch (err) {
          if (err instanceof AppError) throw err;
          throw new AppError(
            502,
            'N8N_UNREACHABLE',
            'Could not reach n8n. Is n8n running? Or set SCHEDULER=builtin in .env.',
          );
        }
        res.status(202).json({ started: true, workflow: name, mode: 'n8n' });
        return;
      }
      // Runs in this process, in the background; progress shows up under "Recent runs".
      void runner.enqueue(name);
      res.status(202).json({ started: true, workflow: name, mode: 'in-process' });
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

  router.get(
    '/companies',
    asyncHandler(async (_req, res) => {
      res.json({ items: await listCompanies(ctx.db) });
    }),
  );

  router.post(
    '/companies',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ careersUrl: z.string().min(8).max(300) }), req.body, 'body');
      res.status(201).json(await addCompany(ctx.db, ctx.http, body.careersUrl));
    }),
  );

  router.delete(
    '/companies/:id',
    asyncHandler(async (req, res) => {
      await deleteCompany(ctx.db, parse(z.string().uuid(), req.params.id, 'id'));
      res.status(204).end();
    }),
  );

  router.get(
    '/profile',
    asyncHandler(async (_req, res) => {
      const profile = await getProfile(ctx.db);
      res.json({
        hasResume: Boolean(profile?.resumeText.trim()),
        characters: profile?.resumeText.length ?? 0,
        updatedAt: profile?.updatedAt ?? null,
      });
    }),
  );

  // Resume upload: send a PDF as application/pdf, or pasted text as JSON {"text": "..."}.
  router.post(
    '/profile/resume',
    asyncHandler(async (req, res) => {
      let text: string;
      if (Buffer.isBuffer(req.body)) {
        text = await extractPdfText(req.body);
      } else {
        const body = parse(z.object({ text: z.string().min(1).max(200_000) }), req.body, 'body');
        text = body.text;
      }
      res.status(201).json(await saveResume(ctx.db, ctx.llm, text));
    }),
  );

  router.get(
    '/knowledge',
    asyncHandler(async (_req, res) => {
      const items = await listChunks(ctx.db);
      res.json({
        items: items.map((c) => ({
          id: c.id,
          sourceType: c.sourceType,
          title: c.title,
          length: c.content.length,
          content: c.content,
          origin: (c.metadata as { kind?: string }).kind ?? 'unknown',
        })),
      });
    }),
  );

  router.post(
    '/knowledge',
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          sourceType: z.enum(['project', 'achievement', 'cover_letter']),
          title: z.string().min(1).max(200),
          content: z.string().min(10).max(100_000),
        }),
        req.body,
        'body',
      );
      res.status(201).json(
        await addManualChunk(ctx.db, ctx.llm, {
          sourceType: body.sourceType,
          title: body.title,
          markdown: body.content,
        }),
      );
    }),
  );

  router.delete(
    '/knowledge/:id',
    asyncHandler(async (req, res) => {
      await deleteChunk(ctx.db, parse(z.string().uuid(), req.params.id, 'id'));
      res.status(204).end();
    }),
  );

  router.post(
    '/knowledge/reindex',
    asyncHandler(async (_req, res) => {
      res.json(await reindexKnowledge(ctx.db, ctx.llm));
    }),
  );

  router.get(
    '/insights',
    asyncHandler(async (_req, res) => {
      res.json(await buildInsights(ctx.db));
    }),
  );

  return router;
}
