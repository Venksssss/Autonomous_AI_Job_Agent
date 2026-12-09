import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { runs } from '../db/schema';
import { errorMessage } from '../lib/errors';
import { logger } from '../lib/logger';
import { hasResume } from '../services/profile';
import type { WorkflowName, WorkflowRunner } from './workflows';

// The built-in schedule (same times as the optional n8n workflows), in the TZ from .env.
export interface ScheduleEntry {
  workflow: WorkflowName;
  hour: number;
  minute: number;
  weekday?: number; // 0 = Sunday; omitted = every day
  // A missed slot (laptop asleep, app not running) still runs if the app comes up within this window.
  catchUpHours: number;
}

export const DEFAULT_SCHEDULE: ScheduleEntry[] = [
  { workflow: 'daily_pipeline', hour: 6, minute: 0, catchUpHours: 18 },
  { workflow: 'daily_digest', hour: 8, minute: 30, catchUpHours: 15 },
  { workflow: 'weekly_summary', hour: 9, minute: 0, weekday: 0, catchUpHours: 72 },
];

interface WallClock {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The wall-clock time in `timeZone` at instant `at`.
export function wallClock(at: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    weekday: WEEKDAYS.indexOf(get('weekday')),
  };
}

// The instant at which the wall clock in `timeZone` shows the given local date and time.
export function zonedInstant(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // Offset of the zone at (roughly) that moment; a second pass settles DST edges.
  let instant = guess;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(new Date(instant), timeZone);
    const shown = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
    instant += guess - shown;
  }
  return new Date(instant);
}

// The most recent slot of `entry` at or before `now`.
export function lastSlot(entry: ScheduleEntry, now: Date, timeZone: string): Date {
  const local = wallClock(now, timeZone);
  for (let back = 0; back <= 7; back++) {
    // Walk back day by day in local calendar terms.
    const d = new Date(Date.UTC(local.year, local.month - 1, local.day - back));
    const weekday = d.getUTCDay();
    if (entry.weekday !== undefined && weekday !== entry.weekday) continue;
    const slot = zonedInstant(
      timeZone,
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      entry.hour,
      entry.minute,
    );
    if (slot.getTime() <= now.getTime()) return slot;
  }
  // Unreachable for valid entries; fall back to a week ago.
  return new Date(now.getTime() - 7 * 24 * 3600 * 1000);
}

async function ranSince(db: Db, workflow: string, since: Date): Promise<boolean> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(runs)
    .where(and(eq(runs.workflow, workflow), gte(runs.startedAt, since)));
  return Number(row?.n ?? 0) > 0;
}

// Which workflows are due right now: their latest slot has passed, is inside the catch-up window,
// and no run of that workflow has started since the slot (so a restart never runs a slot twice).
export async function dueWorkflows(
  db: Db,
  now: Date,
  timeZone: string,
  schedule: ScheduleEntry[] = DEFAULT_SCHEDULE,
): Promise<WorkflowName[]> {
  const due: { workflow: WorkflowName; slot: Date }[] = [];
  for (const entry of schedule) {
    const slot = lastSlot(entry, now, timeZone);
    if (now.getTime() - slot.getTime() > entry.catchUpHours * 3600 * 1000) continue;
    if (await ranSince(db, entry.workflow, slot)) continue;
    due.push({ workflow: entry.workflow, slot });
  }
  // Oldest slot first, so a late start runs the pipeline before the digest.
  return due.sort((a, b) => a.slot.getTime() - b.slot.getTime()).map((d) => d.workflow);
}

export interface Scheduler {
  stop(): void;
  tick(): Promise<void>;
}

// Checks once a minute and queues whatever is due. No cron dependency, no n8n needed.
export function startScheduler(deps: {
  db: Db;
  runner: WorkflowRunner;
  timeZone: string;
  schedule?: ScheduleEntry[];
  intervalMs?: number;
  now?: () => Date;
}): Scheduler {
  const now = deps.now ?? (() => new Date());
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      // Nothing is scheduled until a resume exists.
      if (!(await hasResume(deps.db))) return;
      const due = await dueWorkflows(deps.db, now(), deps.timeZone, deps.schedule);
      for (const workflow of due) {
        if (deps.runner.isBusyWith(workflow)) continue;
        logger.info({ workflow }, 'scheduled workflow due');
        void deps.runner.enqueue(workflow, { scheduled: true });
      }
    } catch (err) {
      logger.error({ reason: errorMessage(err) }, 'scheduler check failed');
    } finally {
      ticking = false;
    }
  };
  // First check shortly after start-up, then every minute.
  const first = setTimeout(() => void tick(), 5_000);
  const timer = setInterval(() => void tick(), deps.intervalMs ?? 60_000);
  first.unref();
  timer.unref();
  return {
    tick,
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
