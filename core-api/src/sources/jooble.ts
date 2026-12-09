import { z } from 'zod';
import { badRequest } from '../lib/errors';
import { stripHtml } from '../lib/html';
import {
  isRemoteText,
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Jooble REST API: POST https://jooble.org/api/{key} with a JSON body. Key on request at jooble.org/api/about.
const ItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  title: z.string(),
  location: z.string().nullable().optional(),
  snippet: z.string().nullable().optional(),
  link: z.string().url(),
  company: z.string().nullable().optional(),
  updated: z.string().nullable().optional(),
});

export const jooble: SourceAdapter = {
  id: 'jooble',
  plan({ queries, locations, keys }) {
    const key = keys.JOOBLE_API_KEY ?? '';
    if (!key) throw badRequest('JOOBLE_API_KEY is not set', 'SOURCE_KEY_MISSING');
    const requests: RequestSpec[] = [];
    for (const keywords of queries) {
      for (const location of locations) {
        requests.push({
          source: 'jooble',
          label: `${keywords} @ ${location}`,
          method: 'POST',
          url: `https://jooble.org/api/${key}`,
          body: { keywords, location, page: 1 },
        });
      }
    }
    return requests;
  },
  items(payload) {
    return (payload as { jobs?: unknown[] } | null)?.jobs ?? [];
  },
  normalize(item): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    const location = parsed.location?.trim() || null;
    return NormalizedJobSchema.parse({
      source: 'jooble',
      externalId: parsed.id,
      title: parsed.title.trim(),
      company: parsed.company?.trim() || 'Unknown company',
      location,
      isRemote: isRemoteText(parsed.title, location),
      description: stripHtml(parsed.snippet),
      url: parsed.link,
      salaryMin: null,
      salaryMax: null,
      postedAt: parsed.updated ?? null,
      raw: item,
    });
  },
};
