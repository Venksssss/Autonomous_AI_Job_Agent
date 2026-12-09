import { and, count, eq, isNull, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { jobMatches, jobs } from '../db/schema';
import { AppError, errorMessage } from '../lib/errors';
import { logger } from '../lib/logger';
import { containsTerm } from '../lib/text';
import { scoreJob, LlmOutputError } from '../llm/tasks';
import type { LlmClient } from '../llm/types';
import { LlmRateLimitError } from '../llm/rateLimiter';
import { getProfile } from './profile';
import { transitionJob } from './status';

export interface ScoreOptions {
  limit: number; // batch size from POST /score?limit=N
  attemptBudget: number; // how many more jobs this run may score (MAX_SCORES_PER_RUN)
  // Jobs already tried in this run; they are not picked again until the next run.
  exclude?: Set<string>;
  // Used to put the most relevant jobs first (see relevance): target keywords and preferred places.
  keywords?: string[];
  preferredPlaces?: string[];
}

export interface ScoreResult {
  attempted: number;
  scored: number;
  failed: number;
  remaining: number;
  // The jobs that were scored in this call, in order (the pipeline sends exactly these).
  scoredIds: string[];
  errors: string[];
  // True when Gemini's quota ran out; the caller should stop asking until the next run.
  rateLimited: boolean;
}

const CANDIDATE_POOL = 200;

// A cheap guess of how well a posting fits, used only to decide which jobs to analyse first:
// target keywords in the title weigh most, then in the start of the description, and a posting in
// a place you want beats a remote one from anywhere. Ties keep their newest-first order.
export function relevance(
  job: { title: string; description: string; location: string | null; isRemote: boolean },
  keywords: string[],
  preferredPlaces: string[],
): number {
  const title = job.title.toLowerCase();
  const body = job.description.slice(0, 1500).toLowerCase();
  let score = 0;
  for (const k of keywords) {
    if (containsTerm(title, k)) score += 3;
    else if (containsTerm(body, k)) score += 1;
  }
  const where = (job.location ?? '').toLowerCase();
  if (!job.isRemote && preferredPlaces.some((p) => where.includes(p.toLowerCase()))) score += 4;
  return score;
}

export function rankByRelevance<T extends Parameters<typeof relevance>[0]>(
  jobList: T[],
  keywords: string[],
  preferredPlaces: string[],
): T[] {
  return jobList
    .map((job, index) => ({ job, index, score: relevance(job, keywords, preferredPlaces) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.job);
}

// A job that fails this many times (network errors, blocked answers) is parked with lastError.
export const MAX_SCORE_ATTEMPTS = 3;

// Scores eligible jobs against the resume (SPEC FR-4). A job is only ever scored once: its
// status moves to `scored` and job_matches holds the single result.
export async function scoreEligibleJobs(
  db: Db,
  llm: LlmClient,
  options: ScoreOptions,
): Promise<ScoreResult> {
  const profile = await getProfile(db);
  if (!profile || !profile.resumeText.trim()) {
    throw new AppError(
      409,
      'NO_RESUME',
      'No resume yet. Upload one in the Knowledge base page first.',
    );
  }
  const batch = Math.max(0, Math.min(options.limit, options.attemptBudget));
  const result: ScoreResult = {
    attempted: 0,
    scored: 0,
    failed: 0,
    remaining: 0,
    scoredIds: [],
    errors: [],
    rateLimited: false,
  };
  if (batch === 0) {
    result.remaining = await countPending(db);
    return result;
  }

  const exclude = options.exclude ?? new Set<string>();
  const conditions = [eq(jobs.status, 'eligible'), isNull(jobs.lastError)];
  if (exclude.size > 0) conditions.push(notInArray(jobs.id, [...exclude]));
  // Newest first, then the best-fitting ones of that pool: with a small per-run budget it matters
  // which jobs get a Gemini call.
  const pool = await db
    .select()
    .from(jobs)
    .where(and(...conditions))
    .orderBy(sql`${jobs.postedAt} DESC NULLS LAST`, sql`${jobs.fetchedAt} DESC`)
    .limit(CANDIDATE_POOL);
  const candidates = rankByRelevance(
    pool,
    options.keywords ?? [],
    options.preferredPlaces ?? [],
  ).slice(0, batch);

  for (const job of candidates) {
    exclude.add(job.id);
    result.attempted += 1;
    try {
      const match = await scoreJob(llm, {
        resumeText: profile.resumeText,
        job: {
          title: job.title,
          company: job.company,
          location: job.location,
          description: job.description,
        },
      });
      await db
        .insert(jobMatches)
        .values({
          jobId: job.id,
          score: match.score,
          matchedSkills: match.matchedSkills,
          missingSkills: match.missingSkills,
          experienceFit: match.experienceFit,
          requirementsSummary: match.requirementsSummary,
          summary: match.summary,
          redFlags: match.redFlags,
          model: llm.models.generate,
        })
        .onConflictDoNothing();
      await transitionJob(db, job.id, 'scored', { source: 'system' });
      result.scored += 1;
      result.scoredIds.push(job.id);
    } catch (err) {
      result.failed += 1;
      const message = errorMessage(err);
      result.errors.push(`score ${job.id}: ${message}`);
      if (err instanceof LlmRateLimitError) {
        // The quota is gone for now: every further call would fail the same way. The job was
        // not at fault, so it keeps its attempts and is scored on the next run.
        logger.warn({ jobId: job.id }, 'LLM rate limit reached; scoring stops for this run');
        result.rateLimited = true;
        break;
      }
      if (err instanceof LlmOutputError) {
        // Unparseable twice: mark the job so it is not retried forever (SPEC FR-4.2).
        await db
          .update(jobs)
          .set({ lastError: message.slice(0, 500), scoreAttempts: job.scoreAttempts + 1 })
          .where(eq(jobs.id, job.id));
      } else {
        const attempts = job.scoreAttempts + 1;
        logger.error({ jobId: job.id, attempts, reason: message }, 'scoring failed');
        await db
          .update(jobs)
          .set({
            scoreAttempts: attempts,
            ...(attempts >= MAX_SCORE_ATTEMPTS
              ? { lastError: `gave up after ${attempts} attempts: ${message}`.slice(0, 500) }
              : {}),
          })
          .where(eq(jobs.id, job.id));
      }
    }
  }
  result.remaining = await countPending(db, exclude);
  return result;
}

// Jobs still waiting to be scored in this run (not parked, not already tried).
async function countPending(db: Db, exclude: Set<string> = new Set()): Promise<number> {
  const conditions = [eq(jobs.status, 'eligible'), isNull(jobs.lastError)];
  if (exclude.size > 0) conditions.push(notInArray(jobs.id, [...exclude]));
  const [row] = await db
    .select({ n: count() })
    .from(jobs)
    .where(and(...conditions));
  return Number(row?.n ?? 0);
}
