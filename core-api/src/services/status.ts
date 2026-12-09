import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { jobs, statusEvents, type JobRow, type JobStatus } from '../db/schema';
import { conflict, notFound } from '../lib/errors';

// Allowed moves. Every change writes a status_events row (SPEC data model).
export const TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  new: ['filtered_out', 'eligible'],
  // A filtered job can be restored by hand if the filter was wrong; it is then scored as usual.
  filtered_out: ['eligible'],
  // An unscored job can be kept or dismissed by hand (for example one whose scoring failed).
  eligible: ['scored', 'saved', 'skipped'],
  scored: ['notified', 'saved', 'skipped', 'applied'],
  notified: ['saved', 'skipped', 'applied'],
  saved: ['applied', 'skipped'],
  skipped: ['saved', 'applied'],
  applied: ['interviewing', 'rejected'],
  interviewing: ['offer', 'rejected'],
  offer: [],
  rejected: [],
};

export type StatusSource = 'telegram' | 'dashboard' | 'system';

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface TransitionOptions {
  source: StatusSource;
  note?: string | null;
  // Extra column values written in the same update (for example filter_reason).
  patch?: Partial<Pick<JobRow, 'filterReason' | 'lastError'>>;
}

export async function transitionJob(
  db: Db,
  jobId: string,
  to: JobStatus,
  opts: TransitionOptions,
): Promise<JobRow> {
  return db.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw notFound(`Job ${jobId} not found`);
    if (!canTransition(job.status, to)) {
      throw conflict(`Cannot move job from ${job.status} to ${to}`);
    }
    const [updated] = await tx
      .update(jobs)
      .set({ status: to, ...(opts.patch ?? {}) })
      .where(eq(jobs.id, jobId))
      .returning();
    await tx.insert(statusEvents).values({
      jobId,
      fromStatus: job.status,
      toStatus: to,
      source: opts.source,
      note: opts.note ?? null,
    });
    if (!updated) throw notFound(`Job ${jobId} not found`);
    return updated;
  });
}

// Adds a note to a job without changing its status (for example a skip reason).
export async function addStatusNote(
  db: Db,
  jobId: string,
  note: string,
  source: StatusSource,
): Promise<void> {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job) throw notFound(`Job ${jobId} not found`);
  await db.insert(statusEvents).values({
    jobId,
    fromStatus: job.status,
    toStatus: job.status,
    source,
    note,
  });
}
