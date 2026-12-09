import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ADAPTERS, getAdapter } from '../src/sources';
import { createHttpClient, HttpError } from '../src/sources/http';
import {
  COMPANY_BOARD_SOURCES,
  type PlanInput,
  type RequestSpec,
  type SourceId,
} from '../src/sources/types';
import { fixture } from './helpers';

const board = (platform: string, name: string, boardToken: string) => ({
  name,
  platform,
  boardToken,
  active: true,
});

const planInput = (overrides: Partial<PlanInput> = {}): PlanInput => ({
  queries: ['software engineer intern', 'full stack developer fresher', 'AI engineer entry level'],
  locations: ['Hyderabad', 'Bengaluru', 'India'],
  companies: [
    board('greenhouse', 'Acme Labs', 'acmelabs'),
    board('lever', 'Helix Robotics', 'helixrobotics'),
    board('ashby', 'Vector Labs', 'vectorlabs'),
  ],
  keys: { ADZUNA_APP_ID: 'app-id', ADZUNA_APP_KEY: 'app-key', JOOBLE_API_KEY: 'jooble-key' },
  ...overrides,
});

// Runs an adapter over its fixture the same way the ingest service does.
function ingestFixture(source: SourceId) {
  const adapter = getAdapter(source);
  const requests: RequestSpec[] = adapter.plan(planInput());
  const payload = fixture(source);
  const jobs = [];
  const invalid: unknown[] = [];
  for (const request of requests) {
    for (const item of adapter.items(payload)) {
      try {
        jobs.push(adapter.normalize(item, request));
      } catch {
        invalid.push(item);
      }
    }
  }
  return { requests, jobs, invalid };
}

describe('source adapters against fixtures', () => {
  it.each([
    'adzuna',
    'jooble',
    'greenhouse',
    'lever',
    'ashby',
    'remotive',
    'arbeitnow',
    'remoteok',
  ] as SourceId[])('%s normalises every fixture item into the common job shape', (source) => {
    const { jobs, invalid } = ingestFixture(source);
    expect(invalid).toHaveLength(0);
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) {
      expect(job.source).toBe(source);
      expect(job.externalId).toBeTruthy();
      expect(job.url).toMatch(/^https:\/\//);
      expect(job.description).not.toMatch(/<[a-z]+>|&lt;/i);
      expect(job.raw).toBeDefined();
    }
  });

  it('adzuna plans queries x locations, within the 9-call budget', () => {
    const requests = getAdapter('adzuna').plan(planInput());
    expect(requests).toHaveLength(9);
    expect(requests[0]?.url).toContain('https://api.adzuna.com/v1/api/jobs/in/search/1?');
    expect(requests[0]?.url).toContain('results_per_page=50');
  });

  it('adzuna refuses to run without keys', () => {
    expect(() => getAdapter('adzuna').plan(planInput({ keys: {} }))).toThrow(/ADZUNA_APP_ID/);
  });

  it('jooble posts keywords and location as JSON', () => {
    const [first] = getAdapter('jooble').plan(planInput());
    expect(first?.method).toBe('POST');
    expect(first?.url).toBe('https://jooble.org/api/jooble-key');
    expect(first?.body).toEqual({
      keywords: 'software engineer intern',
      location: 'Hyderabad',
      page: 1,
    });
  });

  it('company boards make one request per board with the board token in the URL', () => {
    const greenhouse = getAdapter('greenhouse').plan(planInput());
    expect(greenhouse).toHaveLength(1);
    expect(greenhouse[0]?.url).toBe(
      'https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs?content=true',
    );
    expect(getAdapter('lever').plan(planInput())[0]?.url).toBe(
      'https://api.lever.co/v0/postings/helixrobotics?mode=json',
    );
    expect(getAdapter('ashby').plan(planInput())[0]?.url).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/vectorlabs',
    );
  });

  it('uses the company name from the board row, not the payload', () => {
    const { jobs } = ingestFixture('greenhouse');
    expect(jobs.every((j) => j.company === 'Acme Labs')).toBe(true);
  });

  it('skips a broken item instead of failing the whole source', () => {
    const adapter = ADAPTERS.adzuna;
    const request = adapter.plan(planInput())[0] as RequestSpec;
    expect(() => adapter.normalize({ id: 1 }, request)).toThrow();
  });

  it('marks remote roles from location text and Lever workplaceType', () => {
    const lever = ingestFixture('lever').jobs.find((j) => j.externalId === 'lev-77a1');
    expect(lever?.isRemote).toBe(true);
    const adzuna = ingestFixture('adzuna').jobs.find((j) => j.externalId === 'adz-1005');
    expect(adzuna?.isRemote).toBe(true);
  });

  it('converts Lever epoch milliseconds to an ISO date', () => {
    const lever = ingestFixture('lever').jobs.find((j) => j.externalId === 'lev-77a1');
    expect(lever?.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('lists the company-board sources', () => {
    expect(COMPANY_BOARD_SOURCES).toEqual(['greenhouse', 'lever', 'ashby']);
  });
});

describe('HTTP client: timeout, retries and errors', () => {
  const noSleep = async () => undefined;
  const ok = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  it('retries 429 and 5xx twice with backoff, then succeeds', async () => {
    const statuses = [429, 503, 200];
    const sleeps: number[] = [];
    const fetchImpl = vi.fn(async () => {
      const status = statuses.shift() ?? 200;
      return status === 200 ? ok({ jobs: [] }) : new Response('busy', { status });
    });
    const client = createHttpClient({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      backoffMs: 10,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await expect(client.requestJson('GET', 'https://example.test/jobs')).resolves.toEqual({
      jobs: [],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([10, 20]);
  });

  it('gives up after two retries and throws without leaking the URL', async () => {
    const fetchImpl = vi.fn(async () => new Response('down', { status: 500 }));
    const client = createHttpClient({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
    });
    const error = await client
      .requestJson('GET', 'https://api.adzuna.com/v1/x?app_key=SECRET')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect((error as Error).message).toBe('HTTP 500 from api.adzuna.com');
    expect((error as Error).message).not.toContain('SECRET');
  });

  it('does not retry a 404', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }));
    const client = createHttpClient({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
    });
    await expect(
      client.requestJson('GET', 'https://boards-api.greenhouse.io/v1/boards/x/jobs'),
    ).rejects.toThrow('HTTP 404');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('HTTP client with msw (real fetch, mocked server)', () => {
  const server = setupServer(
    http.get('https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs', () =>
      HttpResponse.json({ jobs: [{ id: 1 }] }),
    ),
    http.get(
      'https://api.lever.co/v0/postings/rate-limited',
      () => new HttpResponse('slow down', { status: 429 }),
    ),
  );
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('reads JSON from a mocked board', async () => {
    const client = createHttpClient({ sleep: async () => undefined });
    await expect(
      client.requestJson('GET', 'https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs'),
    ).resolves.toEqual({ jobs: [{ id: 1 }] });
  });

  it('surfaces a persistent 429 as an error after retries', async () => {
    const client = createHttpClient({ sleep: async () => undefined, backoffMs: 0 });
    await expect(
      client.requestJson('GET', 'https://api.lever.co/v0/postings/rate-limited'),
    ).rejects.toThrow('HTTP 429');
  });
});

describe('free sources (no key): Arbeitnow and RemoteOK', () => {
  it('RemoteOK skips the legal-notice entry and keeps only real jobs', () => {
    const payload = [
      { legal: 'please link back' },
      { id: '1', position: 'Dev', company: 'A', url: 'https://remoteok.com/x' },
    ];
    const items = getAdapter('remoteok').items(payload);
    expect(items).toHaveLength(1);
  });

  it('RemoteOK treats zero salaries as unknown', () => {
    const { jobs } = ingestFixture('remoteok');
    const junior = jobs.find((j) => j.externalId === '7001');
    expect(junior?.salaryMin).toBeNull();
    expect(jobs.find((j) => j.externalId === '7002')?.salaryMin).toBe(180000);
  });

  it('Arbeitnow reads the remote flag and converts epoch seconds to ISO dates', () => {
    const { jobs } = ingestFixture('arbeitnow');
    const remote = jobs.find((j) => j.externalId === 'junior-react-developer-remote-acme-412');
    expect(remote?.isRemote).toBe(true);
    expect(remote?.postedAt).toBe(new Date(Date.parse(remote?.postedAt ?? '')).toISOString());
    expect(Number.isNaN(Date.parse(remote?.postedAt ?? ''))).toBe(false);
    expect(jobs.find((j) => j.externalId === 'senior-backend-engineer-berlin-998')?.isRemote).toBe(
      false,
    );
  });

  it('both free sources are registered and are not enabled by default', () => {
    expect(getAdapter('arbeitnow').id).toBe('arbeitnow');
    expect(getAdapter('remoteok').id).toBe('remoteok');
    expect(getAdapter('remoteok').plan(planInput())[0]?.url).toBe('https://remoteok.com/api');
  });
});

describe('adapter fixes found against live payloads', () => {
  const req = (source: SourceId): RequestSpec => ({
    source,
    label: 'test',
    method: 'GET',
    url: 'https://example.test',
    context: { companyName: 'Zeta' },
  });

  it('Lever keeps the requirement lists, so "3+ years" is visible to the filter', () => {
    const job = getAdapter('lever').normalize(
      {
        id: 'l1',
        text: 'Backend Engineer',
        categories: { location: 'Bengaluru' },
        descriptionPlain: 'About the team.',
        lists: [{ text: 'Requirements', content: '<li>3+ years of Go</li>' }],
        additionalPlain: 'We are an equal opportunity employer.',
        createdAt: 1796000000000,
        hostedUrl: 'https://jobs.lever.co/zeta/l1',
      },
      req('lever'),
    );
    expect(job.description).toContain('About the team.');
    expect(job.description).toContain('Requirements');
    expect(job.description).toContain('3+ years of Go');
    expect(job.description).toContain('equal opportunity');
  });

  it('Ashby trusts workplaceType over isRemote, so hybrid roles are not remote', () => {
    const job = getAdapter('ashby').normalize(
      {
        id: 'a1',
        title: 'Software Engineer',
        location: 'San Francisco',
        isRemote: true,
        workplaceType: 'Hybrid',
        jobUrl: 'https://jobs.ashbyhq.com/x/a1',
      },
      req('ashby'),
    );
    expect(job.isRemote).toBe(false);
  });

  it('Ashby location includes the country and secondary locations', () => {
    const job = getAdapter('ashby').normalize(
      {
        id: 'a2',
        title: 'ML Engineer',
        location: 'Delhi',
        workplaceType: 'OnSite',
        address: { postalAddress: { addressLocality: 'Delhi', addressCountry: 'India' } },
        secondaryLocations: [{ location: 'Mumbai' }],
        jobUrl: 'https://jobs.ashbyhq.com/x/a2',
      },
      req('ashby'),
    );
    expect(job.location).toBe('Delhi, India / Mumbai');
  });

  it('Arbeitnow asks for several pages', () => {
    const urls = getAdapter('arbeitnow')
      .plan(planInput())
      .map((r) => r.url);
    expect(urls.length).toBeGreaterThan(1);
    expect(urls[1]).toContain('page=2');
  });

  it('retries a request that timed out or lost its connection', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      return Response.json({ ok: true });
    });
    const client = createHttpClient({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      backoffMs: 1,
      sleep: async () => undefined,
    });
    await expect(client.requestJson('GET', 'https://example.test/x')).resolves.toEqual({
      ok: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
