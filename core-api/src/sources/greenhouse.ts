import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  isRemoteText,
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Greenhouse public board API, one request per company board, no key.
// GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true
const ItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  title: z.string(),
  absolute_url: z.string().url(),
  location: z.object({ name: z.string().nullable().optional() }).nullable().optional(),
  content: z.string().nullable().optional(),
  first_published: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
});

export const greenhouse: SourceAdapter = {
  id: 'greenhouse',
  plan({ companies }) {
    return companies
      .filter((c) => c.platform === 'greenhouse' && c.active)
      .map((c) => ({
        source: 'greenhouse' as const,
        label: c.name,
        method: 'GET' as const,
        url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.boardToken)}/jobs?content=true`,
        context: { companyName: c.name, boardToken: c.boardToken },
      }));
  },
  items(payload) {
    return (payload as { jobs?: unknown[] } | null)?.jobs ?? [];
  },
  normalize(item, request: RequestSpec): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    const location = parsed.location?.name?.trim() || null;
    return NormalizedJobSchema.parse({
      source: 'greenhouse',
      externalId: parsed.id,
      title: parsed.title.trim(),
      company: request.context?.companyName ?? 'Unknown company',
      location,
      isRemote: isRemoteText(location),
      // Greenhouse returns entity-escaped HTML; stripHtml decodes it first.
      description: stripHtml(parsed.content),
      url: parsed.absolute_url,
      salaryMin: null,
      salaryMax: null,
      postedAt: parsed.first_published ?? parsed.updated_at ?? null,
      raw: item,
    });
  },
};
