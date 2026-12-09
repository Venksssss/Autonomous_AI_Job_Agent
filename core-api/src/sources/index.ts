import { badRequest } from '../lib/errors';
import { adzuna } from './adzuna';
import { arbeitnow } from './arbeitnow';
import { ashby } from './ashby';
import { greenhouse } from './greenhouse';
import { jooble } from './jooble';
import { lever } from './lever';
import { remoteok } from './remoteok';
import { remotive } from './remotive';
import { SOURCE_IDS, type SourceAdapter, type SourceId } from './types';

export const ADAPTERS: Record<SourceId, SourceAdapter> = {
  adzuna,
  jooble,
  greenhouse,
  lever,
  ashby,
  remotive,
  arbeitnow,
  remoteok,
};

export function getAdapter(id: string): SourceAdapter {
  if (!(SOURCE_IDS as readonly string[]).includes(id)) {
    throw badRequest(`Unknown source "${id}"`, 'UNKNOWN_SOURCE');
  }
  return ADAPTERS[id as SourceId];
}

// Parses a careers URL such as https://boards.greenhouse.io/acme or https://jobs.lever.co/acme.
export function parseCareersUrl(input: string): {
  platform: 'greenhouse' | 'lever' | 'ashby';
  boardToken: string;
} {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw badRequest(
      'Paste a full careers URL, e.g. https://boards.greenhouse.io/acme',
      'INVALID_CAREERS_URL',
    );
  }
  const host = url.hostname.toLowerCase();
  const platform = host.endsWith('greenhouse.io')
    ? 'greenhouse'
    : host === 'jobs.lever.co'
      ? 'lever'
      : host === 'jobs.ashbyhq.com'
        ? 'ashby'
        : null;
  if (!platform) {
    throw badRequest(
      'Only Greenhouse, Lever and Ashby careers pages are supported',
      'UNSUPPORTED_PLATFORM',
    );
  }
  const token = url.pathname.split('/').filter(Boolean)[0] ?? '';
  if (!/^[A-Za-z0-9._-]+$/.test(token)) {
    throw badRequest('Could not find the board name in that URL', 'INVALID_CAREERS_URL');
  }
  return { platform, boardToken: token };
}
