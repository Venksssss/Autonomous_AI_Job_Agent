import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Remotive (optional source): remote roles worldwide. One call a day, as their terms ask.
// GET https://remotive.com/api/remote-jobs?limit=50
const ItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  url: z.string().url(),
  title: z.string(),
  company_name: z.string(),
  candidate_required_location: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  publication_date: z.string().nullable().optional(),
});

export const remotive: SourceAdapter = {
  id: 'remotive',
  plan() {
    const request: RequestSpec = {
      source: 'remotive',
      label: 'remote roles',
      method: 'GET',
      url: 'https://remotive.com/api/remote-jobs?limit=50',
    };
    return [request];
  },
  items(payload) {
    return (payload as { jobs?: unknown[] } | null)?.jobs ?? [];
  },
  normalize(item): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    return NormalizedJobSchema.parse({
      source: 'remotive',
      externalId: parsed.id,
      title: parsed.title.trim(),
      company: parsed.company_name.trim(),
      location: parsed.candidate_required_location?.trim() || null,
      isRemote: true,
      description: stripHtml(parsed.description),
      url: parsed.url,
      salaryMin: null,
      salaryMax: null,
      postedAt: parsed.publication_date ?? null,
      raw: item,
    });
  },
};
