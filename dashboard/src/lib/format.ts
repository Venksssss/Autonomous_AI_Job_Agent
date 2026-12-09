// Pure helpers used by the pages. Kept free of React so they can be unit-tested.

export const STATUS_LABELS: Record<string, string> = {
  new: 'New',
  filtered_out: 'Filtered out',
  eligible: 'Eligible',
  scored: 'Scored',
  notified: 'Notified',
  saved: 'Saved',
  skipped: 'Skipped',
  applied: 'Applied',
  interviewing: 'Interviewing',
  offer: 'Offer',
  rejected: 'Rejected',
};

// Columns of the Pipeline board, in the order a job usually moves through them.
export const PIPELINE_COLUMNS = [
  'scored',
  'notified',
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'skipped',
] as const;

// Allowed moves mirror the TRANSITIONS table in core-api/src/services/status.ts. The server is
// the source of truth (and sends `allowedMoves` per job); this table is only a fallback.
export const ALLOWED_MOVES: Record<string, string[]> = {
  new: ['filtered_out', 'eligible'],
  filtered_out: ['eligible'],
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

export function canMove(from: string, to: string): boolean {
  return from !== to && (ALLOWED_MOVES[from] ?? []).includes(to);
}

// Prefer the per-job list the API sends; fall back to the client table if it is missing.
export function canMoveJob(
  job: { status: string; allowedMoves?: readonly string[] | null },
  to: string,
): boolean {
  if (job.status === to) return false;
  if (Array.isArray(job.allowedMoves)) return job.allowedMoves.includes(to);
  return canMove(job.status, to);
}

// "Showing 100 of 240" when a column holds more jobs than were fetched; null otherwise.
export function columnCountLabel(shown: number, total: number): string | null {
  return total > shown ? `showing ${shown} of ${total}` : null;
}

export function scoreTone(score: number | null): 'high' | 'mid' | 'low' | 'none' {
  if (score === null) return 'none';
  if (score >= 70) return 'high';
  if (score >= 60) return 'mid';
  return 'low';
}

export function formatScore(score: number | null): string {
  return score === null ? '—' : String(score);
}

// "a, b ,, c" -> ["a", "b", "c"]
export function parseList(input: string): string[] {
  return input
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function formatList(values: string[]): string {
  return values.join(', ');
}

export function formatDateTime(iso: string | null, locale = 'en-IN'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(locale, {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function relativeDays(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '—';
  const diff = now.getTime() - new Date(iso).getTime();
  const days = Math.floor(diff / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

// Route handling for the hash router: "#/jobs/123" -> ["jobs", "123"]
export function parseHash(hash: string): string[] {
  return (hash.replace(/^#\/?/, '').split('?')[0] ?? '')
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => decodeURIComponent(s));
}

export function groupBy<T>(items: T[], key: (item: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const item of items) {
    const k = key(item);
    (out[k] ??= []).push(item);
  }
  return out;
}

// "#/jobs?q=acme" -> URLSearchParams {q: "acme"}
export function hashParams(hash: string): URLSearchParams {
  const i = hash.indexOf('?');
  return new URLSearchParams(i === -1 ? '' : hash.slice(i + 1));
}
