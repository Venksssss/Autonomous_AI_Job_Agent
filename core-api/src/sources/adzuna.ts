import { z } from 'zod';
import { badRequest } from '../lib/errors';
import { stripHtml } from '../lib/html';
import { toNumberOrNull } from '../lib/text';
import {
  isRemoteText,
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Adzuna India search. Check developer.adzuna.com for current terms and limits before changing this.
// Budget: queries x locations, one page each (9 calls a day with the default settings).
const ItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  title: z.string(),
  description: z.string().default(''),
  redirect_url: z.string().url(),
  created: z.string().nullable().optional(),
  company: z.object({ display_name: z.string() }),
  location: z.object({ display_name: z.string().optional() }).optional(),
  salary_min: z.number().nullable().optional(),
  salary_max: z.number().nullable().optional(),
});

export const adzuna: SourceAdapter = {
  id: 'adzuna',
  plan({ queries, locations, keys }) {
    const appId = keys.ADZUNA_APP_ID ?? '';
    const appKey = keys.ADZUNA_APP_KEY ?? '';
    if (!appId || !appKey)
      throw badRequest('ADZUNA_APP_ID and ADZUNA_APP_KEY are not set', 'SOURCE_KEY_MISSING');
    const requests: RequestSpec[] = [];
    for (const what of queries) {
      for (const where of locations) {
        const params = new URLSearchParams({
          app_id: appId,
          app_key: appKey,
          what,
          where,
          results_per_page: '50',
          max_days_old: '2',
        });
        requests.push({
          source: 'adzuna',
          label: `${what} @ ${where}`,
          method: 'GET',
          url: `https://api.adzuna.com/v1/api/jobs/in/search/1?${params.toString()}`,
        });
      }
    }
    return requests;
  },
  items(payload) {
    return (payload as { results?: unknown[] } | null)?.results ?? [];
  },
  normalize(item): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    const location = parsed.location?.display_name ?? null;
    return NormalizedJobSchema.parse({
      source: 'adzuna',
      externalId: parsed.id,
      title: parsed.title.trim(),
      company: parsed.company.display_name.trim(),
      location,
      isRemote: isRemoteText(parsed.title, location),
      description: stripHtml(parsed.description),
      url: parsed.redirect_url,
      salaryMin: toNumberOrNull(parsed.salary_min),
      salaryMax: toNumberOrNull(parsed.salary_max),
      postedAt: parsed.created ?? null,
      raw: item,
    });
  },
};
