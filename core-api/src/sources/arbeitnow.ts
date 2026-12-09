import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Arbeitnow: public job-board API, no key. The board is mostly European, so the location filter
// keeps only remote roles and roles in your allowed locations.
// GET https://www.arbeitnow.com/api/job-board-api?page=N  ->  { data: [...], links, meta }
// A page holds about 300 postings (roughly a day and a half), so a few pages cover a missed day.
export const ARBEITNOW_PAGES = 3;
const ItemSchema = z.object({
  slug: z.string().min(1),
  company_name: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  remote: z.boolean().optional(),
  url: z.string().url(),
  location: z.string().nullable().optional(),
  created_at: z.number().nullable().optional(),
});

export const arbeitnow: SourceAdapter = {
  id: 'arbeitnow',
  plan() {
    return Array.from({ length: ARBEITNOW_PAGES }, (_, i): RequestSpec => ({
      source: 'arbeitnow',
      label: `job board page ${i + 1}`,
      method: 'GET',
      url: `https://www.arbeitnow.com/api/job-board-api?page=${i + 1}`,
    }));
  },
  items(payload) {
    const data = (payload as { data?: unknown[] } | null)?.data;
    return Array.isArray(data) ? data : [];
  },
  normalize(item): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    return NormalizedJobSchema.parse({
      source: 'arbeitnow',
      externalId: parsed.slug,
      title: parsed.title.trim(),
      company: parsed.company_name.trim(),
      location: parsed.location?.trim() || null,
      isRemote: parsed.remote === true,
      description: stripHtml(parsed.description),
      url: parsed.url,
      salaryMin: null,
      salaryMax: null,
      postedAt:
        parsed.created_at !== null && parsed.created_at !== undefined
          ? new Date(parsed.created_at * 1000).toISOString()
          : null,
      raw: item,
    });
  },
};
