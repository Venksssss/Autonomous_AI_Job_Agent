import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  generatedMaterials,
  jobMatches,
  jobs,
  knowledgeChunks,
  type JobMatchRow,
  type JobRow,
} from '../db/schema';
import { daysAgo } from '../lib/dates';
import { AppError, errorMessage, notFound } from '../lib/errors';
import { isRateLimitError, isTransientError, LlmRateLimitError } from '../llm/rateLimiter';
import { logger } from '../lib/logger';
import { splitSentences, wordCount } from '../lib/text';
import { checkGrounding, writeMaterials, LlmOutputError } from '../llm/tasks';
import type { LlmClient } from '../llm/types';
import { retrieveChunks } from '../rag/retriever';
import { getProfile } from './profile';

export interface GenerateDeps {
  db: Db;
  llm: LlmClient;
  ragTopK: number;
  ragMinSimilarity: number;
}

export type GenerateOutcome = 'generated' | 'no_context' | 'no_resume';

// Builds the cover letter and bullets for one scored job, then runs the grounding check (FR-5).
export async function generateForJob(
  deps: GenerateDeps,
  job: JobRow,
  match: JobMatchRow,
): Promise<GenerateOutcome> {
  const profile = await getProfile(deps.db);
  if (!profile || !profile.resumeText.trim()) return 'no_resume';

  const chunks = await retrieveChunks(
    deps.db,
    deps.llm,
    match.requirementsSummary || `${job.title} ${job.company}`,
    {
      topK: deps.ragTopK,
      minSimilarity: Math.min(deps.ragMinSimilarity, deps.llm.maxMinSimilarity ?? 1),
    },
  );
  if (chunks.length === 0) return 'no_context';

  const materials = await writeMaterials(deps.llm, {
    job: { title: job.title, company: job.company },
    requirementsSummary: match.requirementsSummary,
    resumeText: profile.resumeText,
    chunks: chunks.map((c) => ({ id: c.id, title: c.title, content: c.content })),
  });

  const paragraphs = materials.coverLetter.map((p) => p.paragraph);
  const letterWords = wordCount(paragraphs.join(' '));
  const notes: string[] = [];
  if (letterWords < 180 || letterWords > 250)
    notes.push(`cover letter is ${letterWords} words (target 180-250)`);

  // Every sentence of the letter and bullets must be backed by the chunks, the resume or the job posting.
  const sentences = [...paragraphs, ...materials.bullets.map((b) => b.text)].flatMap((t) =>
    splitSentences(t),
  );
  const sources = [
    ...chunks.map((c) => c.content),
    profile.resumeText,
    `${job.title} at ${job.company}`,
  ];
  let unsupported: { sentence: string; reason: string }[] = [];
  let groundingPassed: boolean;
  try {
    unsupported = (await checkGrounding(deps.llm, { sentences, sources })).unsupportedClaims;
    groundingPassed = unsupported.length === 0;
    for (const claim of unsupported)
      notes.push(`unsupported: "${claim.sentence}" (${claim.reason})`);
  } catch (err) {
    // A quota or network blip is temporary: save nothing, so the next run writes and checks the
    // letter again. Any other failure is recorded, and the letter is not marked as checked.
    if (err instanceof LlmRateLimitError || isRateLimitError(err) || isTransientError(err)) {
      throw err;
    }
    groundingPassed = false;
    notes.push(`grounding check could not run: ${errorMessage(err)}`);
  }

  const retrievedIds = chunks.map((c) => c.id);
  await deps.db.transaction(async (tx) => {
    await tx.delete(generatedMaterials).where(eq(generatedMaterials.jobId, job.id));
    await tx.insert(generatedMaterials).values({
      jobId: job.id,
      coverLetter: paragraphs.join('\n\n'),
      paragraphSources: materials.coverLetter,
      tailoredBullets: materials.bullets,
      retrievedChunkIds: retrievedIds,
      groundingPassed,
      groundingNotes: notes.join('\n'),
      model: deps.llm.models.generate,
    });
  });
  return 'generated';
}

export interface GenerateResult {
  attempted: number;
  generated: number;
  noContext: number;
  failed: number;
  errors: string[];
}

// Jobs that can still get a letter: scored, and those already sent or kept but without one
// (for example because the knowledge base was empty when they were scored).
const OPEN_STATUSES = ['scored', 'notified', 'saved'] as const;
// Older jobs are not worth new Gemini calls.
const GENERATE_WINDOW_DAYS = 14;
// A uuid that matches nothing, for "these jobs: none".
const NO_JOB = '00000000-0000-0000-0000-000000000000';

// Runs generation for every open job at or above GENERATE_THRESHOLD that has no materials yet.
export async function generateMaterials(
  deps: GenerateDeps & {
    generateThreshold: number;
    limit?: number;
    now?: Date;
    // Only these jobs (the batch just scored); omitted = every open job without a letter.
    jobIds?: string[];
  },
): Promise<GenerateResult> {
  const result: GenerateResult = {
    attempted: 0,
    generated: 0,
    noContext: 0,
    failed: 0,
    errors: [],
  };
  // Nothing to retrieve from: skip the embedding call each job would otherwise make.
  const [kb] = await deps.db.select({ n: sql<number>`count(*)::int` }).from(knowledgeChunks);
  const hasKnowledge = Number(kb?.n ?? 0) > 0;

  const candidates = await deps.db
    .select({ job: jobs, match: jobMatches })
    .from(jobs)
    .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .leftJoin(generatedMaterials, eq(generatedMaterials.jobId, jobs.id))
    .where(
      and(
        inArray(jobs.status, [...OPEN_STATUSES]),
        gte(jobMatches.score, deps.generateThreshold),
        gte(jobs.fetchedAt, daysAgo(GENERATE_WINDOW_DAYS, deps.now ?? new Date())),
        isNull(generatedMaterials.id),
        ...(deps.jobIds ? [inArray(jobs.id, deps.jobIds.length ? deps.jobIds : [NO_JOB])] : []),
      ),
    )
    .orderBy(desc(jobMatches.score))
    .limit(deps.limit ?? 50);

  if (!hasKnowledge) {
    result.noContext = candidates.length;
    return result;
  }

  for (const row of candidates) {
    result.attempted += 1;
    try {
      const outcome = await generateForJob(deps, row.job, row.match);
      if (outcome === 'generated') result.generated += 1;
      else result.noContext += 1;
    } catch (err) {
      result.failed += 1;
      const message = errorMessage(err);
      result.errors.push(`generate ${row.job.id}: ${message}`);
      logger.error(
        { jobId: row.job.id, reason: message, invalidOutput: err instanceof LlmOutputError },
        'generation failed',
      );
      // The quota is shared: once it is gone, the remaining letters wait for the next run.
      if (err instanceof LlmRateLimitError) break;
    }
  }
  return result;
}

// Rebuilds materials for one job on demand (dashboard "Regenerate" and Telegram).
export async function regenerateMaterials(
  deps: GenerateDeps,
  jobId: string,
): Promise<GenerateOutcome> {
  const [row] = await deps.db
    .select({ job: jobs, match: jobMatches })
    .from(jobs)
    .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .where(eq(jobs.id, jobId));
  if (!row) throw notFound(`No scored match for job ${jobId}`);
  const outcome = await generateForJob(deps, row.job, row.match);
  if (outcome === 'no_context') {
    throw new AppError(
      422,
      'NO_CONTEXT',
      'No knowledge chunks matched this job. Add projects or achievements first.',
    );
  }
  if (outcome === 'no_resume') throw new AppError(409, 'NO_RESUME', 'Upload your resume first.');
  return outcome;
}
