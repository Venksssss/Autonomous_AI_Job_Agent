import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES_DIR } from '../lib/paths';
import type { HttpClient, SourceId } from './types';

const HOST_TO_SOURCE: Record<string, SourceId> = {
  'api.adzuna.com': 'adzuna',
  'jooble.org': 'jooble',
  'boards-api.greenhouse.io': 'greenhouse',
  'api.lever.co': 'lever',
  'api.ashbyhq.com': 'ashby',
  'remotive.com': 'remotive',
  'www.arbeitnow.com': 'arbeitnow',
  'remoteok.com': 'remoteok',
};

// Fixture dates are tokens such as "__AGE_1D__" (ISO string) or "__AGE_MS_1D__" (epoch ms),
// so demo postings always look fresh whenever the demo runs.
export function rebaseFixtureDates(value: unknown, now: Date = new Date()): unknown {
  if (Array.isArray(value)) return value.map((v) => rebaseFixtureDates(v, now));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, rebaseFixtureDates(v, now)]),
    );
  }
  if (typeof value === 'string') {
    const iso = /^__AGE_(\d+)D__$/.exec(value);
    if (iso) return new Date(now.getTime() - Number(iso[1]) * 86_400_000).toISOString();
    const ms = /^__AGE_MS_(\d+)D__$/.exec(value);
    if (ms) return now.getTime() - Number(ms[1]) * 86_400_000;
    const secs = /^__AGE_S_(\d+)D__$/.exec(value);
    if (secs) return Math.floor((now.getTime() - Number(secs[1]) * 86_400_000) / 1000);
  }
  return value;
}

export function loadSourceFixture(source: SourceId, now: Date = new Date()): unknown {
  const file = path.join(FIXTURES_DIR, 'sources', `${source}.json`);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  return rebaseFixtureDates(raw, now);
}

// Demo mode: answers every source request from fixtures/sources. No network, no keys.
export function createFixtureHttp(now: () => Date = () => new Date()): HttpClient {
  return {
    async requestJson(_method, url) {
      const parsed = new URL(url);
      const source = HOST_TO_SOURCE[parsed.host];
      if (!source) throw new Error(`No demo fixture for ${parsed.host}`);
      // The fixture is one page; later pages of a paginated feed are empty.
      const page = Number(parsed.searchParams.get('page') ?? '1');
      if (page > 1) return { data: [], links: { next: null } };
      return loadSourceFixture(source, now());
    },
  };
}
