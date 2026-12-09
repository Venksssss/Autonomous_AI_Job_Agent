import { and, desc, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { jobMatches, jobs, statusEvents } from '../db/schema';
import { daysAgo } from '../lib/dates';
import type { Notifier } from '../telegram/notifier';
import { formatWeekly, type WeeklyData } from '../telegram/format';

const distinctJobsWithEvent = async (db: Db, to: string, since?: Date): Promise<string[]> => {
  const conditions = [eq(statusEvents.toStatus, to as 'applied')];
  if (since) conditions.push(gte(statusEvents.createdAt, since));
  const rows = await db
    .selectDistinct({ id: statusEvents.jobId })
    .from(statusEvents)
    .where(and(...conditions));
  return rows.map((r) => r.id);
};

export async function buildWeeklyData(db: Db, now: Date = new Date()): Promise<WeeklyData> {
  const since = daysAgo(7, now);
  const count = async (where: ReturnType<typeof and>) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(where);
    return Number(row?.n ?? 0);
  };
  const fetched = await count(gte(jobs.fetchedAt, since));
  const eligible = await count(
    and(gte(jobs.fetchedAt, since), notInArray(jobs.status, ['new', 'filtered_out'])),
  );
  const [scoredRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobMatches)
    .where(gte(jobMatches.createdAt, since));
  const notified = (await distinctJobsWithEvent(db, 'notified', since)).length;
  const applied = (await distinctJobsWithEvent(db, 'applied', since)).length;
  const interviews = (await distinctJobsWithEvent(db, 'interviewing', since)).length;
  const offers = (await distinctJobsWithEvent(db, 'offer', since)).length;

  // Response rate and score of applied jobs use everything ever applied to, so small weeks stay meaningful.
  const everApplied = await distinctJobsWithEvent(db, 'applied');
  let responseRate: number | null = null;
  let avgAppliedScore: number | null = null;
  if (everApplied.length > 0) {
    const responded = await db
      .selectDistinct({ id: statusEvents.jobId })
      .from(statusEvents)
      .where(
        and(
          inArray(statusEvents.jobId, everApplied),
          inArray(statusEvents.toStatus, ['interviewing', 'offer', 'rejected']),
        ),
      );
    responseRate = responded.length / everApplied.length;
    const scores = await db
      .select({ score: jobMatches.score })
      .from(jobMatches)
      .where(inArray(jobMatches.jobId, everApplied));
    if (scores.length > 0)
      avgAppliedScore = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
  }

  const allMissing = await db.select({ missing: jobMatches.missingSkills }).from(jobMatches);
  const counts = new Map<string, number>();
  for (const row of allMissing)
    for (const skill of row.missing) counts.set(skill, (counts.get(skill) ?? 0) + 1);
  const topMissing = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([skill, n]) => ({ skill, count: n }));

  const open = await db
    .select({ job: jobs, match: jobMatches })
    .from(jobs)
    .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
    .where(inArray(jobs.status, ['scored', 'notified', 'saved']))
    .orderBy(desc(jobMatches.score))
    .limit(3);

  return {
    fetched,
    eligible,
    scored: Number(scoredRow?.n ?? 0),
    notified,
    applied,
    interviews,
    offers,
    avgAppliedScore,
    responseRate,
    topMissing,
    bestOpen: open.map((r) => ({
      title: r.job.title,
      company: r.job.company,
      score: r.match.score,
      url: r.job.url,
    })),
  };
}

// Sends the Sunday summary (FR-7.2).
export async function sendWeeklySummary(deps: {
  db: Db;
  notifier: Notifier;
  now?: Date;
}): Promise<WeeklyData> {
  const data = await buildWeeklyData(deps.db, deps.now);
  await deps.notifier.sendMessage({ text: formatWeekly(data) });
  return data;
}

export const FUNNEL_STAGES = [
  'Fetched',
  'Eligible',
  'Scored',
  'Notified',
  'Applied',
  'Interviewing',
  'Offer',
] as const;

export interface Insights {
  funnel: { stage: string; count: number }[];
  scoreDistribution: { bucket: string; count: number }[];
  topMissingSkills: { skill: string; count: number }[];
  jobsPerSourcePerDay: { day: string; source: string; count: number }[];
  totals: { jobs: number; filteredOut: number; matches: number };
}

export async function buildInsights(db: Db, now: Date = new Date()): Promise<Insights> {
  const [total] = await db.select({ n: sql<number>`count(*)::int` }).from(jobs);
  const [filteredRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(eq(jobs.status, 'filtered_out'));
  const [eligibleRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(notInArray(jobs.status, ['new', 'filtered_out']));
  const [matchRow] = await db.select({ n: sql<number>`count(*)::int` }).from(jobMatches);
  const notified = (await distinctJobsWithEvent(db, 'notified')).length;
  const applied = (await distinctJobsWithEvent(db, 'applied')).length;
  const interviewing = (await distinctJobsWithEvent(db, 'interviewing')).length;
  const offer = (await distinctJobsWithEvent(db, 'offer')).length;

  const scores = await db.select({ score: jobMatches.score }).from(jobMatches);
  const buckets = ['0-39', '40-59', '60-69', '70-79', '80-89', '90-100'];
  const bucketOf = (s: number) =>
    s >= 90 ? 5 : s >= 80 ? 4 : s >= 70 ? 3 : s >= 60 ? 2 : s >= 40 ? 1 : 0;
  const counts = buckets.map(() => 0);
  for (const { score } of scores) counts[bucketOf(score)] = (counts[bucketOf(score)] ?? 0) + 1;

  const missingRows = await db.select({ missing: jobMatches.missingSkills }).from(jobMatches);
  const missingCounts = new Map<string, number>();
  for (const row of missingRows) {
    for (const skill of row.missing) missingCounts.set(skill, (missingCounts.get(skill) ?? 0) + 1);
  }

  const perDay = await db.execute(sql`
    SELECT to_char(fetched_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
           source::text AS source,
           count(*)::int AS count
    FROM jobs
    WHERE fetched_at >= ${daysAgo(14, now)}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `);

  return {
    funnel: [
      { stage: 'Fetched', count: Number(total?.n ?? 0) },
      { stage: 'Eligible', count: Number(eligibleRow?.n ?? 0) },
      { stage: 'Scored', count: Number(matchRow?.n ?? 0) },
      { stage: 'Notified', count: notified },
      { stage: 'Applied', count: applied },
      { stage: 'Interviewing', count: interviewing },
      { stage: 'Offer', count: offer },
    ],
    scoreDistribution: buckets.map((bucket, i) => ({ bucket, count: counts[i] ?? 0 })),
    topMissingSkills: [...missingCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([skill, n]) => ({ skill, count: n })),
    jobsPerSourcePerDay: (
      perDay as unknown as { rows: { day: string; source: string; count: number }[] }
    ).rows,
    totals: {
      jobs: Number(total?.n ?? 0),
      filteredOut: Number(filteredRow?.n ?? 0),
      matches: Number(matchRow?.n ?? 0),
    },
  };
}
