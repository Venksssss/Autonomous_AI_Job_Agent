import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { jobs } from '../db/schema';
import { daysAgo } from '../lib/dates';
import { AppError } from '../lib/errors';
import { containsTerm } from '../lib/text';
import type { Settings } from '../settings/schema';
import { transitionJob } from './status';

// Regions that rule out a candidate based in India when a remote role names them.
const RESTRICTED_REGION =
  /\b(us|usa|u\.s\.|united states|uk|united kingdom|great britain|europe|eu|emea|germany|france|spain|italy|netherlands|poland|switzerland|ireland|sweden|canada|mexico|brazil|latam|north america|latin america|australia|oceania|new zealand|japan|california|new york|texas|florida|washington|massachusetts|illinois|colorado|palo alto|san francisco|seattle|austin|boston|chicago|fresno|los angeles|toronto|vancouver|berlin|munich|paris|amsterdam|dublin|zurich|winterthur|sydney|melbourne)\b/i;
// Locations that stay open for an India-based candidate.
const OPEN_TO_INDIA = /\b(worldwide|anywhere|global|asia|apac|india|south asia)\b/i;

export type FilterVerdict = { ok: true } | { ok: false; reason: string };

// Patterns that state a required number of years, e.g. "3+ years", "minimum 4 years",
// "5-7 years" (the lower bound is what the candidate must already have), "2 years of experience".
const YEAR_PATTERNS: RegExp[] = [
  /(\d{1,2})\s*\+\s*(?:years?|yrs?)/gi,
  /(?:minimum|min\.?|at least|atleast)\s+(\d{1,2})\s*(?:years?|yrs?)/gi,
  /(\d{1,2})\s*(?:-|–|to)\s*\d{1,2}\s*(?:years?|yrs?)/gi,
  /(\d{1,2})\s*(?:years?|yrs?)\s+(?:of\s+)?(?:relevant\s+|professional\s+|work\s+)?experience/gi,
];

// Highest number of years the description requires, or 0 when none is stated.
export function requiredYears(description: string): number {
  let max = 0;
  for (const pattern of YEAR_PATTERNS) {
    for (const match of description.matchAll(pattern)) {
      const years = Number(match[1]);
      if (Number.isFinite(years) && years > max) max = years;
    }
  }
  return max;
}

export interface FilterInput {
  title: string;
  description: string;
  location: string | null;
  isRemote: boolean;
  postedAt: Date | null;
}

// Cheap rules run before any LLM call (SPEC FR-2). The first failing rule wins.
export function evaluateJob(job: FilterInput, s: Settings, now: Date = new Date()): FilterVerdict {
  if (job.postedAt && job.postedAt < daysAgo(s.maxJobAgeDays, now)) {
    return { ok: false, reason: `stale: older than ${s.maxJobAgeDays} days` };
  }
  for (const word of s.excludedTitleWords) {
    if (containsTerm(job.title, word)) return { ok: false, reason: `title contains "${word}"` };
  }
  const years = requiredYears(job.description);
  if (years > s.maxYearsExperience) {
    return { ok: false, reason: `asks for ${years}+ years (max ${s.maxYearsExperience})` };
  }
  // The generic "Remote" entry means "remote", not a place, so place checks ignore it.
  const places = s.allowedLocations.filter((loc) => loc.trim().toLowerCase() !== 'remote');
  // Any location that names a region the candidate is not in (e.g. "US Only", "Remote Germany",
  // "Australia - Remote, Canada") is rejected unless it also names an open region or an allowed place.
  if (job.location && RESTRICTED_REGION.test(job.location)) {
    const open =
      OPEN_TO_INDIA.test(job.location) ||
      places.some((loc) => containsTerm(job.location ?? '', loc));
    if (!open) return { ok: false, reason: `role restricted to: ${job.location}` };
  }
  if (!job.isRemote) {
    const allowed =
      job.location !== null && places.some((loc) => containsTerm(job.location ?? '', loc));
    if (!allowed)
      return { ok: false, reason: `location not allowed: ${job.location ?? 'unknown'}` };
  }
  const text = `${job.title} ${job.description}`;
  if (!s.keywords.some((k) => containsTerm(text, k))) {
    return { ok: false, reason: 'no target keyword' };
  }
  return { ok: true };
}

export interface FilterResult {
  evaluated: number;
  eligible: number;
  filteredOut: number;
}

// Moves every `new` job to `eligible` or `filtered_out` (FR-2.5).
export async function filterNewJobs(
  db: Db,
  s: Settings,
  now: Date = new Date(),
): Promise<FilterResult> {
  const pending = await db.select().from(jobs).where(eq(jobs.status, 'new'));
  const result: FilterResult = { evaluated: pending.length, eligible: 0, filteredOut: 0 };
  for (const job of pending) {
    const verdict = evaluateJob(
      {
        title: job.title,
        description: job.description,
        location: job.location,
        isRemote: job.isRemote,
        postedAt: job.postedAt,
      },
      s,
      now,
    );
    try {
      if (verdict.ok) {
        await transitionJob(db, job.id, 'eligible', { source: 'system' });
        result.eligible += 1;
      } else {
        await transitionJob(db, job.id, 'filtered_out', {
          source: 'system',
          note: verdict.reason,
          patch: { filterReason: verdict.reason },
        });
        result.filteredOut += 1;
      }
    } catch (err) {
      // Another run (or the user) moved this job meanwhile: it is no longer ours to filter.
      if (err instanceof AppError && err.status === 409) continue;
      throw err;
    }
  }
  return result;
}
