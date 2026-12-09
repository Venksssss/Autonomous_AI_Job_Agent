import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { companies, jobs } from '../db/schema';
import { getAdapter } from '../sources';
import {
  COMPANY_BOARD_SOURCES,
  emptyCounts,
  type HttpClient,
  type NormalizedJob,
  type RequestSpec,
  type SourceCounts,
  type SourceId,
} from '../sources/types';
import { daysAgo } from '../lib/dates';
import { errorMessage } from '../lib/errors';
import { logger } from '../lib/logger';
import { fingerprint } from '../lib/fingerprint';
import type { Settings } from '../settings/schema';

export interface IngestDeps {
  db: Db;
  http: HttpClient;
  settings: Settings;
  keys: Record<string, string | undefined>;
  now?: () => Date;
  // Pause between company-board calls (SPEC: 1 second between requests).
  boardDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface IngestResult {
  source: SourceId;
  counts: SourceCounts;
  errors: string[];
}

type UpsertOutcome = 'new' | 'duplicate' | 'stale';

const isBoard = (source: string) => (COMPANY_BOARD_SOURCES as readonly string[]).includes(source);

// Inserts a job unless it is already known by (source, external_id) or by fingerprint.
// When the same role arrives from a company board after an aggregator, the board record wins (FR-1.3).
export async function upsertJob(
  db: Db,
  job: NormalizedJob,
  now: Date,
  maxJobAgeDays: number,
): Promise<UpsertOutcome> {
  if (job.postedAt && new Date(job.postedAt) < daysAgo(maxJobAgeDays, now)) return 'stale';

  const [sameSource] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.source, job.source), eq(jobs.externalId, job.externalId)));
  if (sameSource) return 'duplicate';

  const fp = fingerprint({
    company: job.company,
    title: job.title,
    location: job.location,
    isRemote: job.isRemote,
  });
  const [sameRole] = await db.select().from(jobs).where(eq(jobs.fingerprint, fp));
  if (sameRole) {
    if (isBoard(job.source) && !isBoard(sameRole.source)) {
      // Keep the job's id and status; take the company board's link and full description.
      await db
        .update(jobs)
        .set({
          source: job.source,
          externalId: job.externalId,
          url: job.url,
          description: job.description,
          raw: job.raw,
          title: job.title,
          company: job.company,
          location: job.location,
          isRemote: job.isRemote,
          postedAt: job.postedAt ? new Date(job.postedAt) : sameRole.postedAt,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
        })
        .where(eq(jobs.id, sameRole.id));
    }
    return 'duplicate';
  }

  const inserted = await db
    .insert(jobs)
    .values({
      source: job.source,
      externalId: job.externalId,
      title: job.title,
      company: job.company,
      location: job.location,
      isRemote: job.isRemote,
      description: job.description,
      url: job.url,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      postedAt: job.postedAt ? new Date(job.postedAt) : null,
      fingerprint: fp,
      status: 'new',
      raw: job.raw,
    })
    .onConflictDoNothing()
    .returning({ id: jobs.id });
  return inserted.length > 0 ? 'new' : 'duplicate';
}

// Runs one source adapter end to end. A failing request is logged and counted; it never throws.
export async function ingestSource(deps: IngestDeps, source: SourceId): Promise<IngestResult> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const boardDelay = deps.boardDelayMs ?? 1000;
  const counts = emptyCounts();
  const errors: string[] = [];
  const adapter = getAdapter(source);

  const boards = await deps.db.select().from(companies);
  let requests: RequestSpec[];
  try {
    requests = adapter.plan({
      queries: deps.settings.queries,
      locations: deps.settings.locations,
      companies: boards,
      keys: deps.keys,
    });
  } catch (err) {
    const message = `${source}: ${errorMessage(err)}`;
    logger.error({ source }, message);
    return { source, counts: { ...counts, failed: 1 }, errors: [message] };
  }

  const budget = deps.settings.sourceBudgets[source];
  if (budget !== undefined && requests.length > budget) {
    logger.warn(
      { source, planned: requests.length, budget },
      'source call budget reached; extra calls skipped',
    );
    requests = requests.slice(0, budget);
  }

  for (const [index, request] of requests.entries()) {
    if (index > 0 && isBoard(source)) await sleep(boardDelay);
    counts.calls += 1;
    let payload: unknown;
    try {
      payload = await deps.http.requestJson(request.method, request.url, request.body);
    } catch (err) {
      counts.failed += 1;
      const message = `${source} ${request.label}: ${errorMessage(err)}`;
      errors.push(message);
      logger.warn({ source, label: request.label }, 'source request failed');
      continue;
    }

    const items = adapter.items(payload);
    counts.fetched += items.length;
    if (request.context?.boardToken) {
      await markBoardChecked(deps.db, source, request.context.boardToken, now());
    }
    for (const item of items) {
      let job: NormalizedJob;
      try {
        job = adapter.normalize(item, request);
      } catch (err) {
        counts.invalid += 1;
        logger.warn({ source, reason: errorMessage(err) }, 'invalid item skipped');
        continue;
      }
      const outcome = await upsertJob(deps.db, job, now(), deps.settings.maxJobAgeDays);
      if (outcome === 'new') counts.new += 1;
      else if (outcome === 'stale') counts.stale += 1;
      else counts.duplicate += 1;
    }
  }

  logger.info({ source, ...counts }, 'source ingested');
  return { source, counts, errors };
}

async function markBoardChecked(
  db: Db,
  source: string,
  boardToken: string,
  when: Date,
): Promise<void> {
  if (!isBoard(source)) return;
  await db
    .update(companies)
    .set({ lastCheckedAt: when })
    .where(
      and(
        eq(companies.platform, source as 'greenhouse' | 'lever' | 'ashby'),
        eq(companies.boardToken, boardToken),
      ),
    );
}
