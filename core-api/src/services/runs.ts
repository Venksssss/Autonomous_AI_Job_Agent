import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { runs, type RunRow } from '../db/schema';
import { notFound } from '../lib/errors';

export async function startRun(db: Db, workflow: string): Promise<RunRow> {
  const [row] = await db.insert(runs).values({ workflow }).returning();
  if (!row) throw new Error('Could not create run');
  return row;
}

async function readRun(db: Db, runId: string): Promise<RunRow> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) throw notFound(`Run ${runId} not found`);
  return row;
}

// Adds numbers to the run's counters, e.g. { scored: 1 }.
export async function addRunCounts(
  db: Db,
  runId: string,
  delta: Record<string, number>,
): Promise<void> {
  const row = await readRun(db, runId);
  const counts: Record<string, unknown> = { ...(row.counts as Record<string, unknown>) };
  for (const [key, value] of Object.entries(delta)) {
    const current = typeof counts[key] === 'number' ? (counts[key] as number) : 0;
    counts[key] = current + value;
  }
  await db.update(runs).set({ counts }).where(eq(runs.id, runId));
}

// Replaces a counter value, e.g. per-source ingest counts.
export async function setRunCount(
  db: Db,
  runId: string,
  key: string,
  value: unknown,
): Promise<void> {
  const row = await readRun(db, runId);
  const counts = { ...(row.counts as Record<string, unknown>), [key]: value };
  await db.update(runs).set({ counts }).where(eq(runs.id, runId));
}

export async function addRunErrors(db: Db, runId: string, errors: string[]): Promise<void> {
  if (errors.length === 0) return;
  const row = await readRun(db, runId);
  const merged = [...(row.errors as string[]), ...errors].slice(-100);
  await db.update(runs).set({ errors: merged }).where(eq(runs.id, runId));
}

export async function finishRun(db: Db, runId: string, errors: string[] = []): Promise<RunRow> {
  await addRunErrors(db, runId, errors);
  const [row] = await db
    .update(runs)
    .set({ finishedAt: new Date() })
    .where(eq(runs.id, runId))
    .returning();
  if (!row) throw notFound(`Run ${runId} not found`);
  return row;
}

export async function listRuns(db: Db, limit = 20): Promise<RunRow[]> {
  return db.select().from(runs).orderBy(desc(runs.startedAt)).limit(limit);
}
