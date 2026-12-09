import { z } from 'zod';
import { stripHtml } from '../lib/html';
import {
  isRemoteText,
  NormalizedJobSchema,
  type NormalizedJob,
  type RequestSpec,
  type SourceAdapter,
} from './types';

// Ashby public job board API, one request per company board, no key.
// GET https://api.ashbyhq.com/posting-api/job-board/{board}
const ItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string().nullable().optional(),
  isRemote: z.boolean().nullable().optional(),
  // "Remote" | "Hybrid" | "OnSite". Ashby sets isRemote=true for many hybrid roles, so this wins.
  workplaceType: z.string().nullable().optional(),
  address: z
    .object({
      postalAddress: z
        .object({
          addressLocality: z.string().nullable().optional(),
          addressCountry: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  secondaryLocations: z
    .array(z.object({ location: z.string().nullable().optional() }).passthrough())
    .nullable()
    .optional(),
  descriptionPlain: z.string().nullable().optional(),
  descriptionHtml: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  jobUrl: z.string().url(),
});

// "Delhi, India / Mumbai": the primary place first (its first comma part is the city used for
// dedupe), then its country, then any secondary locations, so the location filter sees them all.
function ashbyLocation(parsed: z.infer<typeof ItemSchema>): string | null {
  const postal = parsed.address?.postalAddress;
  const primary = parsed.location?.trim() || postal?.addressLocality?.trim() || '';
  const country = postal?.addressCountry?.trim() || '';
  const head =
    primary && country && !primary.toLowerCase().includes(country.toLowerCase())
      ? `${primary}, ${country}`
      : primary || country;
  const secondary = (parsed.secondaryLocations ?? [])
    .map((s) => s.location?.trim() ?? '')
    .filter((s) => s && s !== primary);
  const all = [head, ...secondary].filter(Boolean).join(' / ');
  return all || null;
}

export const ashby: SourceAdapter = {
  id: 'ashby',
  plan({ companies }) {
    return companies
      .filter((c) => c.platform === 'ashby' && c.active)
      .map((c) => ({
        source: 'ashby' as const,
        label: c.name,
        method: 'GET' as const,
        url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.boardToken)}`,
        context: { companyName: c.name, boardToken: c.boardToken },
      }));
  },
  items(payload) {
    return (payload as { jobs?: unknown[] } | null)?.jobs ?? [];
  },
  normalize(item, request: RequestSpec): NormalizedJob {
    const parsed = ItemSchema.parse(item);
    const location = ashbyLocation(parsed);
    const workplace = parsed.workplaceType?.trim().toLowerCase();
    return NormalizedJobSchema.parse({
      source: 'ashby',
      externalId: parsed.id,
      title: parsed.title.trim(),
      company: request.context?.companyName ?? 'Unknown company',
      location,
      isRemote: workplace ? workplace === 'remote' : (parsed.isRemote ?? isRemoteText(location)),
      description: parsed.descriptionPlain?.trim() || stripHtml(parsed.descriptionHtml),
      url: parsed.jobUrl,
      salaryMin: null,
      salaryMax: null,
      postedAt: parsed.publishedAt ?? null,
      raw: item,
    });
  },
};
