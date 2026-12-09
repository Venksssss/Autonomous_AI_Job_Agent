// Settings form draft <-> API patch. Kept free of React so it can be unit-tested.
import type { Settings } from './api';
import { formatList, parseList } from './format';

export const DEFAULT_BATCH_SIZE = 5;

export type Draft = {
  queries: string;
  locations: string;
  excludedTitleWords: string;
  keywords: string;
  allowedLocations: string;
  maxJobAgeDays: string;
  maxYearsExperience: string;
  maxScoresPerRun: string;
  batchSize: string;
  digestThreshold: string;
  generateThreshold: string;
  digestMaxJobs: string;
  digestTime: string;
  ragTopK: string;
  ragMinSimilarity: string;
};

export const NUMERIC_FIELDS = [
  'maxJobAgeDays',
  'maxYearsExperience',
  'maxScoresPerRun',
  'batchSize',
  'digestThreshold',
  'generateThreshold',
  'digestMaxJobs',
  'ragTopK',
  'ragMinSimilarity',
] as const satisfies readonly (keyof Draft & keyof Settings)[];

export const LIST_FIELDS = [
  'queries',
  'locations',
  'excludedTitleWords',
  'keywords',
  'allowedLocations',
] as const satisfies readonly (keyof Draft & keyof Settings)[];

export const FIELD_LABELS: Record<(typeof NUMERIC_FIELDS)[number], string> = {
  maxJobAgeDays: 'Max job age',
  maxYearsExperience: 'Max years of experience',
  maxScoresPerRun: 'Jobs analysed per run',
  batchSize: 'Telegram update every N jobs',
  digestThreshold: 'Digest minimum score',
  generateThreshold: 'Generate threshold',
  digestMaxJobs: 'Digest max jobs',
  ragTopK: 'Knowledge chunks per letter',
  ragMinSimilarity: 'Minimum similarity',
};

export function toDraft(s: Settings): Draft {
  return {
    queries: formatList(s.queries),
    locations: formatList(s.locations),
    excludedTitleWords: formatList(s.excludedTitleWords),
    keywords: formatList(s.keywords),
    allowedLocations: formatList(s.allowedLocations),
    maxJobAgeDays: String(s.maxJobAgeDays),
    maxYearsExperience: String(s.maxYearsExperience),
    maxScoresPerRun: String(s.maxScoresPerRun),
    batchSize: String(s.batchSize ?? DEFAULT_BATCH_SIZE),
    digestThreshold: String(s.digestThreshold),
    generateThreshold: String(s.generateThreshold),
    digestMaxJobs: String(s.digestMaxJobs),
    digestTime: s.digestTime,
    ragTopK: String(s.ragTopK),
    ragMinSimilarity: String(s.ragMinSimilarity),
  };
}

export type PatchResult = { ok: true; patch: Partial<Settings> } | { ok: false; error: string };

// Refuses blank or non-numeric numeric fields instead of silently sending 0 / NaN.
export function toPatch(d: Draft): PatchResult {
  const invalid = NUMERIC_FIELDS.filter((k) => {
    const raw = d[k].trim();
    return raw === '' || !Number.isFinite(Number(raw));
  });
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Enter a number for: ${invalid.map((k) => FIELD_LABELS[k]).join(', ')}.`,
    };
  }
  const patch: Partial<Settings> = { digestTime: d.digestTime.trim() };
  for (const k of LIST_FIELDS) patch[k] = parseList(d[k]);
  for (const k of NUMERIC_FIELDS) patch[k] = Number(d[k].trim());
  return { ok: true, patch };
}

// Inclusive bounds per numeric field; mirrors the API's validation.
export const RANGES: Record<(typeof NUMERIC_FIELDS)[number], [number, number]> = {
  maxJobAgeDays: [1, 60],
  maxYearsExperience: [0, 30],
  maxScoresPerRun: [1, 50],
  batchSize: [1, 20],
  digestThreshold: [0, 100],
  generateThreshold: [0, 100],
  digestMaxJobs: [1, 50],
  ragTopK: [1, 20],
  ragMinSimilarity: [0, 1],
};

// Per-field inline errors; an empty object means the draft can be saved.
export function validateDraft(d: Draft): Partial<Record<keyof Draft, string>> {
  const errors: Partial<Record<keyof Draft, string>> = {};
  for (const k of NUMERIC_FIELDS) {
    const raw = d[k].trim();
    const n = Number(raw);
    const [min, max] = RANGES[k];
    if (raw === '' || !Number.isFinite(n)) errors[k] = 'Enter a number.';
    else if (n < min || n > max) errors[k] = `Must be between ${min} and ${max}.`;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.digestTime.trim()))
    errors.digestTime = 'Use HH:MM, 24-hour.';
  return errors;
}
