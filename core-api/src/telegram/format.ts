import { escapeHtml, truncate } from '../lib/html';
import type { InlineButton } from './notifier';

export const SKIP_REASONS = [
  { code: 'nr', label: 'Not interested' },
  { code: 'ts', label: 'Too senior' },
  { code: 'wl', label: 'Wrong location' },
] as const;

// Callback data is "{action}:{jobId}" (or "rs:{reason}:{jobId}"). Telegram allows 64 bytes; a UUID fits.
export const cb = {
  applied: (id: string) => `ap:${id}`,
  saved: (id: string) => `sv:${id}`,
  skipped: (id: string) => `sk:${id}`,
  coverLetter: (id: string) => `cl:${id}`,
  regenerate: (id: string) => `rg:${id}`,
  reason: (code: string, id: string) => `rs:${code}:${id}`,
};

export interface DigestJob {
  id: string;
  title: string;
  company: string;
  location: string | null;
  url: string;
  source: string;
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  summary: string;
  redFlags: string[];
  groundingPassed: boolean | null; // null when no materials exist yet
}

export function formatDigestHeader(matches: number, checked: number): string {
  return `Good morning! <b>${matches}</b> new matches today (from ${checked} jobs checked).`;
}

export interface BatchInfo {
  index: number; // 1-based
  analysedSoFar: number;
  budget: number; // the run's cap (maxScoresPerRun)
}

// Header of one batch update: "Update 2 · 10 of up to 20 jobs analysed".
export function formatBatchHeader(matches: number, analysed: number, batch: BatchInfo): string {
  const word = matches === 1 ? 'match' : 'matches';
  return `📬 <b>Update ${batch.index}</b> · ${batch.analysedSoFar} of up to ${batch.budget} jobs analysed
<b>${matches}</b> new ${word} in the last ${analysed} jobs:`;
}

export function formatBatchNone(analysed: number, threshold: number, batch: BatchInfo): string {
  return `📭 <b>Update ${batch.index}</b> · ${batch.analysedSoFar} of up to ${batch.budget} jobs analysed
None of the last ${analysed} scored ${threshold} or above.`;
}

export function formatRunSummary(input: {
  analysed: number;
  matches: number;
  waiting: number;
  rateLimited: boolean;
  noResume: boolean;
}): string {
  if (input.noResume) {
    return '⚠️ Jobs were collected, but there is no resume yet, so nothing was analysed. Upload it on the dashboard (Knowledge base).';
  }
  if (input.analysed === 0) return '✅ Run finished: no new jobs to analyse today.';
  const lines = [
    `✅ <b>Run finished</b>: ${input.analysed} jobs analysed, ${input.matches} sent as matches.`,
  ];
  if (input.rateLimited)
    lines.push('The AI model’s free quota ran out; the rest continues in the next run.');
  else if (input.waiting > 0) lines.push(`${input.waiting} more are waiting for the next run.`);
  return lines.join('\n');
}

export function formatNoMatches(checked: number, threshold: number): string {
  return `No new matches today. ${checked} jobs checked, none scored ${threshold} or above.`;
}

// Friendly names for the card footer. RemoteOK's terms ask for the "Remote OK" name and a link back.
const SOURCE_NAMES: Record<string, string> = {
  remoteok: 'Remote OK',
  arbeitnow: 'Arbeitnow',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  remotive: 'Remotive',
  adzuna: 'Adzuna',
  jooble: 'Jooble',
};

export function formatJobCard(job: DigestJob): string {
  const lines = [
    `<b>${job.score}/100</b> · <b>${escapeHtml(job.title)}</b> — ${escapeHtml(job.company)}${
      job.location ? ` (${escapeHtml(job.location)})` : ''
    }`,
    `Matched: ${escapeHtml(list(job.matchedSkills)) || '—'}`,
    `Missing: ${escapeHtml(list(job.missingSkills)) || '—'}`,
    `Why: ${escapeHtml(truncate(job.summary, 300)) || '—'}`,
  ];
  if (job.redFlags.length > 0) lines.push(`⚠ Red flags: ${escapeHtml(list(job.redFlags))}`);
  lines.push(`Source: ${escapeHtml(SOURCE_NAMES[job.source] ?? job.source)}`);
  if (job.groundingPassed === false) {
    lines.push('⚠ Grounding check flagged a claim — review the cover letter before using it.');
  }
  return lines.join('\n');
}

export function jobButtons(job: Pick<DigestJob, 'id' | 'url'>): InlineButton[][] {
  return [
    [
      { text: 'Applied', callback_data: cb.applied(job.id) },
      { text: 'Save', callback_data: cb.saved(job.id) },
      { text: 'Skip', callback_data: cb.skipped(job.id) },
    ],
    [
      { text: 'Cover letter', callback_data: cb.coverLetter(job.id) },
      { text: 'Open job', url: job.url },
    ],
  ];
}

export function skipReasonButtons(jobId: string): InlineButton[][] {
  return [SKIP_REASONS.map((r) => ({ text: r.label, callback_data: cb.reason(r.code, jobId) }))];
}

export function formatCoverLetter(input: {
  title: string;
  company: string;
  coverLetter: string;
  bullets: { text: string }[];
  groundingPassed: boolean;
}): string {
  const bullets = input.bullets.map((b) => `• ${escapeHtml(b.text)}`).join('\n');
  const warning = input.groundingPassed
    ? ''
    : '\n⚠ Grounding check flagged a claim. Check every sentence.';
  return [
    `<b>${escapeHtml(input.title)}</b> at ${escapeHtml(input.company)}`,
    '',
    escapeHtml(input.coverLetter),
    '',
    '<b>Resume bullets</b>',
    bullets,
    warning,
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n')
    .trim();
}

export interface WeeklyData {
  fetched: number;
  eligible: number;
  scored: number;
  notified: number;
  applied: number;
  interviews: number;
  offers: number;
  avgAppliedScore: number | null;
  responseRate: number | null;
  topMissing: { skill: string; count: number }[];
  bestOpen: { title: string; company: string; score: number; url: string }[];
}

export function formatWeekly(data: WeeklyData): string {
  const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);
  const missing = data.topMissing.length
    ? data.topMissing.map((m) => `${escapeHtml(m.skill)} (${m.count})`).join(', ')
    : 'none yet';
  const open = data.bestOpen.length
    ? data.bestOpen
        .map((j) => `• ${j.score}/100 ${escapeHtml(j.title)} — ${escapeHtml(j.company)}`)
        .join('\n')
    : '• none open right now';
  return [
    '<b>Weekly summary</b>',
    `Found ${data.fetched} · eligible ${data.eligible} · scored ${data.scored} · notified ${data.notified}`,
    `Applied ${data.applied} · interviews ${data.interviews} · offers ${data.offers}`,
    `Response rate ${pct(data.responseRate)} · average score of applied jobs ${data.avgAppliedScore === null ? 'n/a' : Math.round(data.avgAppliedScore)}`,
    `Top missing skills: ${missing}`,
    '',
    '<b>Best open matches</b>',
    open,
  ].join('\n');
}

export function formatStats(data: {
  fetched: number;
  scored: number;
  applied: number;
  interviews: number;
  offers: number;
}): string {
  return `This week: found ${data.fetched}, scored ${data.scored}, applied ${data.applied}, interviews ${data.interviews}, offers ${data.offers}.`;
}

const list = (items: string[]) => items.slice(0, 6).join(', ');
