import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { generatedMaterials, jobMatches, jobs, statusEvents } from '../db/schema';
import { daysAgo } from '../lib/dates';
import { logger } from '../lib/logger';
import type { Notifier } from '../telegram/notifier';
import {
  formatBatchHeader,
  formatBatchNone,
  formatDigestHeader,
  formatJobCard,
  formatNoMatches,
  jobButtons,
  type BatchInfo,
  type DigestJob,
} from '../telegram/format';

// A uuid that matches nothing, for "these jobs: none".
const NO_JOB = '00000000-0000-0000-0000-000000000000';
import type { Settings } from '../settings/schema';

export interface DigestResult {
  sent: number;
  checked: number;
  message: 'matches' | 'none';
}

// Sends the daily digest (SPEC FR-6). Each job is its own message with buttons; sent jobs become `notified`.
export async function sendDailyDigest(deps: {
  db: Db;
  notifier: Notifier;
  settings: Settings;
  now?: Date;
  // Only these jobs (one batch of a run); omitted = every scored job above the threshold.
  jobIds?: string[];
  // Present for a batch update: changes the wording and how an empty batch is reported.
  batch?: BatchInfo;
  // Say nothing when there is nothing to send (scheduled runs; a manual run still answers).
  quietWhenEmpty?: boolean;
}): Promise<DigestResult> {
  const now = deps.now ?? new Date();
  const [checkedRow] = await deps.db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(gte(jobs.fetchedAt, daysAgo(1, now)));
  const checked = Number(checkedRow?.n ?? 0);

  const rows = await deps.db
    .select({ job: jobs, match: jobMatches, materials: generatedMaterials })
    .from(jobs)
    .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .leftJoin(generatedMaterials, eq(generatedMaterials.jobId, jobs.id))
    .where(
      and(
        eq(jobs.status, 'scored'),
        gte(jobMatches.score, deps.settings.digestThreshold),
        ...(deps.jobIds ? [inArray(jobs.id, deps.jobIds.length ? deps.jobIds : [NO_JOB])] : []),
      ),
    )
    .orderBy(desc(jobMatches.score))
    .limit(deps.settings.digestMaxJobs);

  if (rows.length === 0) {
    if (deps.batch) {
      await deps.notifier.sendMessage({
        text: formatBatchNone(deps.jobIds?.length ?? 0, deps.settings.digestThreshold, deps.batch),
      });
    } else if (!deps.quietWhenEmpty) {
      await deps.notifier.sendMessage({
        text: formatNoMatches(checked, deps.settings.digestThreshold),
      });
    }
    return { sent: 0, checked, message: 'none' };
  }

  // Claim the jobs first (scored -> notified in one statement), so a second digest running at the
  // same time finds nothing to send instead of sending every card again.
  const claimedIds = new Set(
    await deps.db.transaction(async (tx) => {
      const claimed = await tx
        .update(jobs)
        .set({ status: 'notified' })
        .where(
          and(
            inArray(
              jobs.id,
              rows.map((r) => r.job.id),
            ),
            eq(jobs.status, 'scored'),
          ),
        )
        .returning({ id: jobs.id });
      if (claimed.length > 0) {
        await tx.insert(statusEvents).values(
          claimed.map((c) => ({
            jobId: c.id,
            fromStatus: 'scored' as const,
            toStatus: 'notified' as const,
            source: 'system' as const,
          })),
        );
      }
      return claimed.map((c) => c.id);
    }),
  );
  const toSend = rows.filter((r) => claimedIds.has(r.job.id));
  if (toSend.length === 0) return { sent: 0, checked, message: 'matches' };

  await deps.notifier.sendMessage({
    text: deps.batch
      ? formatBatchHeader(toSend.length, deps.jobIds?.length ?? toSend.length, deps.batch)
      : formatDigestHeader(toSend.length, checked),
  });
  let sent = 0;
  for (const row of toSend) {
    const card: DigestJob = {
      id: row.job.id,
      title: row.job.title,
      company: row.job.company,
      source: row.job.source,
      location: row.job.location,
      url: row.job.url,
      score: row.match.score,
      matchedSkills: row.match.matchedSkills,
      missingSkills: row.match.missingSkills,
      summary: row.match.summary,
      redFlags: row.match.redFlags,
      groundingPassed: row.materials ? row.materials.groundingPassed : null,
    };
    try {
      await deps.notifier.sendMessage({ text: formatJobCard(card), buttons: jobButtons(card) });
      sent += 1;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      logger.error({ jobId: row.job.id, reason }, 'digest item failed; job goes back to the queue');
      await releaseClaim(deps.db, row.job.id, reason).catch(() => undefined);
    }
  }
  return { sent, checked, message: 'matches' };
}

// A card that could not be sent goes back to `scored`, so the next digest sends it.
async function releaseClaim(db: Db, jobId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const reverted = await tx
      .update(jobs)
      .set({ status: 'scored' })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'notified')))
      .returning({ id: jobs.id });
    if (reverted.length === 0) return;
    await tx.insert(statusEvents).values({
      jobId,
      fromStatus: 'notified',
      toStatus: 'scored',
      source: 'system',
      note: `digest send failed: ${reason.slice(0, 300)}`,
    });
  });
}

// Lists jobs notified today, used by /today.
export async function jobsNotifiedToday(db: Db, now: Date = new Date()): Promise<DigestJob[]> {
  const notifiedIds = db
    .selectDistinct({ id: statusEvents.jobId })
    .from(statusEvents)
    .where(
      and(eq(statusEvents.toStatus, 'notified'), gte(statusEvents.createdAt, daysAgo(1, now))),
    );
  const rows = await db
    .select({ job: jobs, match: jobMatches })
    .from(jobs)
    .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .where(and(eq(jobs.status, 'notified'), inArray(jobs.id, notifiedIds)))
    .orderBy(desc(jobMatches.score))
    .limit(10);
  return rows.map((r) => ({
    id: r.job.id,
    title: r.job.title,
    company: r.job.company,
    source: r.job.source,
    location: r.job.location,
    url: r.job.url,
    score: r.match.score,
    matchedSkills: r.match.matchedSkills,
    missingSkills: r.match.missingSkills,
    summary: r.match.summary,
    redFlags: r.match.redFlags,
    groundingPassed: null,
  }));
}
