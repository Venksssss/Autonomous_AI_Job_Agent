import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, eq, and } from 'drizzle-orm';
import { createContext, type AppContext } from '../src/context';
import { loadEnv } from '../src/env';
import { MEMORY_DATA_DIR } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { companies, jobs, jobMatches, generatedMaterials, statusEvents } from '../src/db/schema';
import { seedSettings, getSettings, updateSettings } from '../src/settings/service';
import { ingestSource } from '../src/services/ingest';
import { filterNewJobs } from '../src/services/filter';
import { transitionJob } from '../src/services/status';
import { saveResume, reindexKnowledge } from '../src/services/profile';
import { runDailyPipeline } from '../src/pipeline/daily';
import { createFakeNotifier } from '../src/telegram/notifier';
import { retrieveChunks } from '../src/rag/retriever';
import { AppError } from '../src/lib/errors';
import { demoResume, fixtureNow } from './helpers';
import { createFixtureHttp } from '../src/sources/demo-http';
import { KNOWLEDGE_DIR } from '../src/lib/paths';

// Runs against a fresh in-memory embedded database (PGlite). No server or setup needed.
describe('database: migrations, dedupe, status, RAG and the end-to-end demo pipeline', () => {
  let ctx: AppContext;

  beforeAll(async () => {
    const env = loadEnv({ DEMO_MODE: 'true', CORE_API_TOKEN: 'test-token-123' });
    ctx = await createContext(env, MEMORY_DATA_DIR);
    ctx.notifier = createFakeNotifier({ logFile: null });
    ctx.http = createFixtureHttp(() => fixtureNow);
    await runMigrations(ctx.db);
    await seedSettings(ctx.db);
    await updateSettings(ctx.db, { ragMinSimilarity: 0.2 });
    await ctx.db.insert(companies).values([
      { name: 'Acme Labs', platform: 'greenhouse', boardToken: 'acmelabs' },
      { name: 'Helix Robotics', platform: 'lever', boardToken: 'helixrobotics' },
      { name: 'Vector Labs', platform: 'ashby', boardToken: 'vectorlabs' },
    ]);
  });

  afterAll(async () => {
    await ctx?.closeDb();
  });

  it('migrations create every table and the vector extension', async () => {
    const rows = await ctx.db.execute(
      sql`select tablename from pg_tables where schemaname = 'public'`,
    );
    const names = (rows as unknown as { rows: { tablename: string }[] }).rows.map(
      (r) => r.tablename,
    );
    for (const t of [
      'profile',
      'knowledge_chunks',
      'companies',
      'jobs',
      'job_matches',
      'generated_materials',
      'status_events',
      'runs',
      'settings',
    ]) {
      expect(names).toContain(t);
    }
    const ext = await ctx.db.execute(
      sql`select extname from pg_extension where extname = 'vector'`,
    );
    expect((ext as unknown as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it('ingesting the same source twice adds 0 new rows (FR-1.2)', async () => {
    const settings = await getSettings(ctx.db);
    const deps = { db: ctx.db, http: ctx.http, settings, keys: ctx.sourceKeys, boardDelayMs: 0 };
    const first = await ingestSource(deps, 'adzuna');
    expect(first.counts.new).toBeGreaterThan(0);
    const second = await ingestSource(deps, 'adzuna');
    expect(second.counts.new).toBe(0);
  });

  it('the Adzuna and Greenhouse copies of the same role collapse to one Greenhouse row (FR-1.3)', async () => {
    const settings = await getSettings(ctx.db);
    const deps = { db: ctx.db, http: ctx.http, settings, keys: ctx.sourceKeys, boardDelayMs: 0 };
    await ingestSource(deps, 'greenhouse');
    const rows = await ctx.db
      .select()
      .from(jobs)
      .where(and(eq(jobs.title, 'Software Engineer Intern'), eq(jobs.company, 'Acme Labs')));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe('greenhouse');
    expect(rows[0]?.url).toContain('boards.greenhouse.io');
  });

  it('a Senior role and a "3+ years" role end up filtered_out with a reason (FR-2)', async () => {
    const settings = await getSettings(ctx.db);
    await ingestSource(
      { db: ctx.db, http: ctx.http, settings, keys: ctx.sourceKeys, boardDelayMs: 0 },
      'lever',
    );
    await filterNewJobs(ctx.db, settings, fixtureNow);
    const senior = await ctx.db.select().from(jobs).where(eq(jobs.externalId, 'adz-1003'));
    expect(senior[0]?.status).toBe('filtered_out');
    expect(senior[0]?.filterReason).toContain('senior');
    const experience = await ctx.db.select().from(jobs).where(eq(jobs.externalId, 'adz-1004'));
    expect(experience[0]?.status).toBe('filtered_out');
    expect(experience[0]?.filterReason).toContain('years');
  });

  it('a status change writes a status_events row; an illegal move is refused (FR-6.3)', async () => {
    // The internship exists once (the Greenhouse copy won the dedupe), so look it up by title.
    const [job] = await ctx.db
      .select()
      .from(jobs)
      .where(eq(jobs.title, 'Software Engineer Intern'));
    expect(job).toBeTruthy();
    await ctx.db.update(jobs).set({ status: 'notified' }).where(eq(jobs.id, job!.id));
    await transitionJob(ctx.db, job!.id, 'applied', { source: 'telegram' });
    const events = await ctx.db.select().from(statusEvents).where(eq(statusEvents.jobId, job!.id));
    expect(events.some((e) => e.toStatus === 'applied' && e.source === 'telegram')).toBe(true);
    await expect(
      transitionJob(ctx.db, job!.id, 'new', { source: 'dashboard' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('retrieval returns the React project chunk first for a React job (FR-3.4, pgvector)', async () => {
    await saveResume(ctx.db, ctx.llm, demoResume());
    const chunks = await retrieveChunks(
      ctx.db,
      ctx.llm,
      'Software Engineer Intern at Acme Labs. Requirements: React, TypeScript, REST APIs, PostgreSQL, Docker.',
      {
        topK: 5,
        minSimilarity: 0.2,
      },
    );
    expect(chunks[0]?.title).toBe('Campus Helpdesk App');
  });

  it('kb reindex only embeds changed content on a second run (FR-3.3)', async () => {
    const first = await reindexKnowledge(ctx.db, ctx.llm, KNOWLEDGE_DIR);
    expect(first.chunks).toBeGreaterThan(0);
    const second = await reindexKnowledge(ctx.db, ctx.llm, KNOWLEDGE_DIR);
    expect(second.embedded).toBe(0);
  });

  it('end to end: ingest, filter, score, generate, digest; then a second run adds nothing (idempotent)', async () => {
    const notifier = createFakeNotifier({ logFile: null });
    const withNotifier = { ...ctx, notifier };
    const first = await runDailyPipeline(withNotifier, { sendWeekly: true });
    expect(Object.values(first.ingested).reduce((sum, c) => sum + c.new, 0)).toBeGreaterThan(0);
    expect(first.eligible).toBeGreaterThan(0);
    expect(first.scored).toBeGreaterThan(0);
    expect(first.digestSent).toBeGreaterThan(0);

    const notified = await ctx.db.select().from(jobs).where(eq(jobs.status, 'notified'));
    expect(notified.length).toBe(first.digestSent);
    const matches = await ctx.db.select().from(jobMatches);
    expect(matches.length).toBeGreaterThan(0);
    const materials = await ctx.db.select().from(generatedMaterials);
    expect(materials.length).toBeGreaterThan(0);
    for (const m of materials) expect(m.retrievedChunkIds.length).toBeGreaterThan(0);
    expect(notifier.messages.some((m) => m.text.includes('Weekly summary'))).toBe(true);

    const messagesBefore = notifier.messages.length;
    const second = await runDailyPipeline(withNotifier, { sendWeekly: false });
    for (const counts of Object.values(second.ingested)) expect(counts.new).toBe(0);
    expect(second.scored).toBe(0);
    expect(second.digestSent).toBe(0);
    // Only the "no matches today" line is sent again, never a job card.
    const newMessages = notifier.messages.slice(messagesBefore);
    expect(newMessages.every((m) => !m.buttons)).toBe(true);
  });

  it('paused settings stop a scheduled run before any work happens', async () => {
    await updateSettings(ctx.db, { paused: true });
    const summary = await runDailyPipeline({
      ...ctx,
      notifier: createFakeNotifier({ logFile: null }),
    });
    expect(summary.scored).toBe(0);
    expect(Object.keys(summary.ingested)).toHaveLength(0);
    await updateSettings(ctx.db, { paused: false });
  });

  it('ingest counts keep only jobs that do not duplicate (no job shown twice)', async () => {
    const rows = await ctx.db.execute(sql`
      select lower(company) as c, lower(title) as t, count(*)::int as n
      from jobs group by 1, 2 having count(*) > 1
    `);
    expect((rows as unknown as { rows: unknown[] }).rows).toHaveLength(0);
    const matchCount = await ctx.db.select({ id: jobMatches.id }).from(jobMatches);
    expect(matchCount.length).toBeGreaterThan(0);
  });
});
