import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  isRemoteText,
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Lever public postings API, one request per company, no key.
// GET https://api.lever.co/v0/postings/{company}?mode=json
const ItemSchema = z.object({
  id: z.string(),
  text: z.string(),
  categories: z.object({ location: z.string().nullable().optional() }).optional(),
  workplaceType: z.string().nullable().optional(),
  descriptionPlain: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  // Requirements and responsibilities live here, not in the description ("3+ years" etc.).
  lists: z
    .array(
      z.object({
        text: z.string().nullable().optional(),
        content: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
  additionalPlain: z.string().nullable().optional(),
  createdAt: z.number().nullable().optional(),
  hostedUrl: z.string().url(),
});

// The full posting text: intro, every list section (with its heading), then the closing text.
function leverDescription(parsed: z.infer<typeof ItemSchema>): string {
  const intro = parsed.descriptionPlain?.trim() || stripHtml(parsed.description);
  const sections = (parsed.lists ?? [])
    .map((l) => [l.text?.trim(), stripHtml(l.content)].filter(Boolean).join('\n'))
    .filter(Boolean);
  return [intro, ...sections, parsed.additionalPlain?.trim()].filter(Boolean).join('\n\n');
}

export const lever: SourceAdapter = {
  id: 'lever',
  plan({ companies }) {
    return companies
      .filter((c) => c.platform === 'lever' && c.active)
      .map((c) => ({
        source: 'lever' as const,
        label: c.name,
        method: 'GET' as const,
        url: `https://api.lever.co/v0/postings/${encodeURIComponent(c.boardToken)}?mode=json`,
        context: { companyName: c.name, boardToken: c.boardToken },
      }));
  },
  items(payload) {
    return Array.isArray(payload) ? payload : [];
  },
  normalize(item, request: RequestSpec): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    const location = parsed.categories?.location?.trim() || null;
    return NormalizedJobSchema.parse({
      source: 'lever',
      externalId: parsed.id,
      title: parsed.text.trim(),
      company: request.context?.companyName ?? 'Unknown company',
      location,
      isRemote: parsed.workplaceType === 'remote' || isRemoteText(location),
      description: leverDescription(parsed),
      url: parsed.hostedUrl,
      salaryMin: null,
      salaryMax: null,
      postedAt: parsed.createdAt ? new Date(parsed.createdAt).toISOString() : null,
      raw: item,
    });
  },
};
