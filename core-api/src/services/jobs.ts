import { and, desc, eq, gte, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  generatedMaterials,
  jobMatches,
  jobs,
  jobSource,
  jobStatus,
  knowledgeChunks,
  statusEvents,
  type JobStatus,
} from '../db/schema';
import { conflict, notFound } from '../lib/errors';
import { TRANSITIONS } from './status';

export interface JobListQuery {
  statuses?: JobStatus[];
  minScore?: number;
  source?: string;
  remote?: boolean;
  q?: string;
  page: number;
  pageSize: number;
}

export async function listJobs(db: Db, query: JobListQuery) {
  const conditions: SQL[] = [];
  if (query.statuses && query.statuses.length > 0)
    conditions.push(inArray(jobs.status, query.statuses));
  if (query.source)
    conditions.push(eq(jobs.source, query.source as (typeof jobSource.enumValues)[number]));
  if (query.remote !== undefined) conditions.push(eq(jobs.isRemote, query.remote));
  if (query.minScore !== undefined) conditions.push(gte(jobMatches.score, query.minScore));
  if (query.q) {
    const pattern = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
    const clause = or(ilike(jobs.title, pattern), ilike(jobs.company, pattern));
    if (clause) conditions.push(clause);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select({ job: jobs, match: jobMatches })
    .from(jobs)
    .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .where(where)
    .orderBy(sql`${jobMatches.score} DESC NULLS LAST`, sql`${jobs.fetchedAt} DESC`)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);

  const [totalRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .where(where);

  return {
    items: rows.map(({ job, match }) => ({
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      isRemote: job.isRemote,
      source: job.source,
      postedAt: job.postedAt,
      fetchedAt: job.fetchedAt,
      status: job.status,
      url: job.url,
      score: match?.score ?? null,
      filterReason: job.filterReason,
      lastError: job.lastError,
      allowedMoves: TRANSITIONS[job.status],
    })),
    total: Number(totalRow?.n ?? 0),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getJobDetail(db: Db, id: string) {
  const [row] = await db
    .select({ job: jobs, match: jobMatches, materials: generatedMaterials })
    .from(jobs)
    .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .leftJoin(generatedMaterials, eq(generatedMaterials.jobId, jobs.id))
    .where(eq(jobs.id, id));
  if (!row) throw notFound(`Job ${id} not found`);

  const history = await db
    .select()
    .from(statusEvents)
    .where(eq(statusEvents.jobId, id))
    .orderBy(desc(statusEvents.createdAt));

  const chunkIds = row.materials?.retrievedChunkIds ?? [];
  const chunks = chunkIds.length
    ? await db
        .select({
          id: knowledgeChunks.id,
          title: knowledgeChunks.title,
          sourceType: knowledgeChunks.sourceType,
          content: knowledgeChunks.content,
        })
        .from(knowledgeChunks)
        .where(inArray(knowledgeChunks.id, chunkIds))
    : [];

  // The raw source payload stays on the server: it can be large and the dashboard never uses it.
  const { raw: _raw, ...job } = row.job;
  return {
    job: { ...job, score: row.match?.score ?? null },
    allowedMoves: TRANSITIONS[row.job.status],
    match: row.match,
    materials: row.materials ? { ...row.materials, chunks } : null,
    history,
  };
}

// Clears a scoring error so the next run scores the job again.
export async function retryScoring(db: Db, id: string): Promise<void> {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (!job) throw notFound(`Job ${id} not found`);
  if (job.status !== 'eligible') {
    throw conflict(`Only jobs waiting to be scored can be retried (this one is ${job.status}).`);
  }
  await db.update(jobs).set({ lastError: null, scoreAttempts: 0 }).where(eq(jobs.id, id));
}

export const JOB_STATUSES = jobStatus.enumValues;
