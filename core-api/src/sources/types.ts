import { z } from 'zod';

export const SOURCE_IDS = [
  'adzuna',
  'jooble',
  'greenhouse',
  'lever',
  'ashby',
  'remotive',
  'arbeitnow',
  'remoteok',
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const COMPANY_BOARD_SOURCES: readonly SourceId[] = ['greenhouse', 'lever', 'ashby'];

// The common job shape every adapter produces (see SPEC "Common job shape").
export const NormalizedJobSchema = z.object({
  source: z.enum(SOURCE_IDS),
  externalId: z.string().min(1),
  title: z.string().min(1),
  company: z.string().min(1),
  location: z.string().nullable(),
  isRemote: z.boolean(),
  description: z.string(),
  url: z.string().url(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  postedAt: z.string().nullable(),
  raw: z.unknown(),
});
export type NormalizedJob = z.infer<typeof NormalizedJobSchema>;

// One HTTP call an adapter wants made. `context` carries board details for company boards.
export interface RequestSpec {
  source: SourceId;
  label: string;
  method: 'GET' | 'POST';
  url: string;
  body?: unknown;
  context?: { companyName?: string; boardToken?: string };
}

export interface HttpClient {
  requestJson(method: 'GET' | 'POST', url: string, body?: unknown): Promise<unknown>;
}

export interface CompanyBoard {
  name: string;
  platform: string;
  boardToken: string;
  active: boolean;
}

export interface PlanInput {
  queries: string[];
  locations: string[];
  companies: CompanyBoard[];
  keys: Record<string, string | undefined>;
}

export interface SourceAdapter {
  id: SourceId;
  // Builds every request for one run. Throws AppError when a required key is missing.
  plan(input: PlanInput): RequestSpec[];
  // Picks the job list out of the response body.
  items(payload: unknown): unknown[];
  // Converts one raw item into NormalizedJob. Throws a ZodError when the item is unusable.
  normalize(item: unknown, request: RequestSpec): NormalizedJob;
}

export interface SourceCounts {
  calls: number;
  fetched: number;
  new: number;
  duplicate: number;
  stale: number;
  invalid: number;
  failed: number;
}

export const emptyCounts = (): SourceCounts => ({
  calls: 0,
  fetched: 0,
  new: 0,
  duplicate: 0,
  stale: 0,
  invalid: 0,
  failed: 0,
});

export function isRemoteText(...parts: (string | null | undefined)[]): boolean {
  return parts.some((p) => !!p && /\b(remote|work from home|wfh)\b/i.test(p));
}
