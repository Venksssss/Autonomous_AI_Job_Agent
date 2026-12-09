import { and, desc, eq } from 'drizzle-orm';
import type { AppContext } from '../context';
import { jobMatches, jobs, type JobStatus } from '../db/schema';
import { buildWeeklyData } from '../services/insights';
import { jobsNotifiedToday } from '../services/digest';
import { getJobDetail } from '../services/jobs';
import { regenerateMaterials } from '../services/generate';
import { addStatusNote, transitionJob } from '../services/status';
import { hasResume } from '../services/profile';
import { getSettings, updateSettings } from '../settings/service';
import type { BotActions, CoverLetterView } from './bot';

// Database-backed implementation of the bot's actions.
export function createDbActions(ctx: AppContext): BotActions {
  const { db } = ctx;

  const view = async (jobId: string): Promise<CoverLetterView | null> => {
    const detail = await getJobDetail(db, jobId);
    if (!detail.materials) return null;
    return {
      title: detail.job.title,
      company: detail.job.company,
      coverLetter: detail.materials.coverLetter,
      bullets: (detail.materials.tailoredBullets as { text: string }[]) ?? [],
      groundingPassed: detail.materials.groundingPassed,
    };
  };

  return {
    async setStatus(jobId: string, to: JobStatus, note?: string) {
      await transitionJob(db, jobId, to, { source: 'telegram', note: note ?? null });
    },
    async addNote(jobId: string, note: string) {
      await addStatusNote(db, jobId, note, 'telegram');
    },
    coverLetter: view,
    async regenerate(jobId: string) {
      const settings = await getSettings(db);
      await regenerateMaterials(
        {
          db,
          llm: ctx.llm,
          ragTopK: settings.ragTopK,
          ragMinSimilarity: settings.ragMinSimilarity,
        },
        jobId,
      );
      return view(jobId);
    },
    notifiedToday() {
      return jobsNotifiedToday(db);
    },
    async savedJobs() {
      const rows = await db
        .select({ job: jobs, match: jobMatches })
        .from(jobs)
        .innerJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(and(eq(jobs.status, 'saved')))
        .orderBy(desc(jobMatches.score))
        .limit(20);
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
    },
    stats() {
      return buildWeeklyData(db);
    },
    hasResume() {
      return hasResume(db);
    },
    async setPaused(paused: boolean) {
      await updateSettings(db, { paused });
    },
  };
}
