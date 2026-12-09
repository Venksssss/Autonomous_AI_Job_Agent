import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// RemoteOK: public JSON feed of remote roles, no key. The first array element is a legal notice,
// not a job, so items() skips anything without an id. Their terms ask that the RemoteOK name and
// a link back are shown wherever their jobs appear; the digest card does both.
// GET https://remoteok.com/api  ->  [ {legal notice}, job, job, ... ]
const ItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  position: z.string(),
  company: z.string(),
  description: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  url: z.string().url(),
  date: z.string().nullable().optional(),
  salary_min: z.number().nullable().optional(),
  salary_max: z.number().nullable().optional(),
});

const positiveOrNull = (n: number | null | undefined): number | null =>
  typeof n === 'number' && n > 0 ? n : null;

export const remoteok: SourceAdapter = {
  id: 'remoteok',
  plan() {
    const request: RequestSpec = {
      source: 'remoteok',
      label: 'remote feed',
      method: 'GET',
      url: 'https://remoteok.com/api',
    };
    return [request];
  },
  items(payload) {
    if (!Array.isArray(payload)) return [];
    return payload.filter(
      (entry) =>
        typeof entry === 'object' && entry !== null && 'id' in entry && 'position' in entry,
    );
  },
  normalize(item): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    return NormalizedJobSchema.parse({
      source: 'remoteok',
      externalId: parsed.id,
      title: parsed.position.trim(),
      company: parsed.company.trim(),
      location: parsed.location?.trim() || null,
      isRemote: true,
      description: stripHtml(parsed.description),
      url: parsed.url,
      salaryMin: positiveOrNull(parsed.salary_min),
      salaryMax: positiveOrNull(parsed.salary_max),
      postedAt: parsed.date ?? null,
      raw: item,
    });
  },
};
