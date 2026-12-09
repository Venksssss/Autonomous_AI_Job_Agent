import { describe, expect, it } from 'vitest';
import { evaluateJob, requiredYears } from '../src/services/filter';
import { chunkMarkdown, estimateTokens, parseFrontMatter } from '../src/rag/chunker';
import { cosineSimilarity, rankByCosine } from '../src/rag/ranking';
import { skillVector, FakeLLM } from '../src/llm/fake';
import { demoResume, settings } from './helpers';

const now = new Date('2026-12-08T06:00:00.000Z');
const daysOld = (d: number) => new Date(now.getTime() - d * 86_400_000);
const base = {
  title: 'Software Engineer Intern',
  description: 'Build REST APIs with React and TypeScript. 0-1 years of experience.',
  location: 'Hyderabad, India',
  isRemote: false,
  postedAt: daysOld(1),
};

describe('filter rules (FR-2)', () => {
  const s = settings();

  it('keeps a fitting entry-level job', () => {
    expect(evaluateJob(base, s, now)).toEqual({ ok: true });
  });

  it.each([
    'Senior Software Engineer',
    'Sr. Backend Developer',
    'Lead Engineer',
    'Principal Engineer',
    'Staff Engineer',
    'Engineering Manager',
    'Head of Software',
    'Director, Engineering',
    'Solutions Architect',
  ])('filters the excluded title word in "%s"', (title) => {
    const verdict = evaluateJob({ ...base, title }, s, now);
    expect(verdict.ok).toBe(false);
  });

  it.each([
    ['Requires 3+ years of experience with React', 3],
    ['Minimum 4 years of professional work', 4],
    ['We need someone with 5-7 years of backend work', 5],
    ['5 years of experience required', 5],
    ['Entry level, 0-1 years experience', 1],
    ['Freshers welcome, 2 years of experience preferred', 2],
  ])('reads experience requirement from "%s"', (text, expected) => {
    expect(requiredYears(text)).toBe(expected);
  });

  it('filters jobs that ask for more years than MAX_YEARS_EXPERIENCE', () => {
    expect(
      evaluateJob({ ...base, description: 'Requires 3+ years of experience with Java.' }, s, now),
    ).toEqual({
      ok: false,
      reason: 'asks for 3+ years (max 2)',
    });
    expect(evaluateJob({ ...base, description: 'Minimum 4 years with React.' }, s, now).ok).toBe(
      false,
    );
  });

  it('keeps jobs at the experience limit', () => {
    expect(
      evaluateJob({ ...base, description: 'React developer, 2 years of experience.' }, s, now).ok,
    ).toBe(true);
  });

  it('filters locations outside the allowed list unless remote', () => {
    expect(evaluateJob({ ...base, location: 'London, United Kingdom' }, s, now).ok).toBe(false);
    expect(evaluateJob({ ...base, location: 'London', isRemote: true }, s, now).ok).toBe(true);
    expect(evaluateJob({ ...base, location: 'Pune, Maharashtra' }, s, now).ok).toBe(true);
  });

  it('needs at least one target keyword', () => {
    expect(
      evaluateJob(
        { ...base, title: 'Marketing Executive', description: 'Run social campaigns.' },
        s,
        now,
      ).ok,
    ).toBe(false);
  });

  it('filters postings older than MAX_JOB_AGE_DAYS', () => {
    expect(evaluateJob({ ...base, postedAt: daysOld(30) }, s, now).ok).toBe(false);
  });
});

describe('chunking (FR-3.2)', () => {
  it('gives every heading (project, achievement) its own chunk', () => {
    const chunks = chunkMarkdown(demoResume());
    const titles = chunks.map((c) => c.title);
    expect(titles).toContain('Campus Helpdesk App');
    expect(titles).toContain('Expense Tracker API');
    expect(titles).toContain('Sentiment Classifier');
    expect(titles).toContain('Hackathon Winner');
  });

  it('splits oversized sections with overlap and keeps chunks under the token limit', () => {
    const longBody = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkMarkdown(`## Big Project\n\n${longBody}`, {
      maxTokens: 300,
      overlapTokens: 50,
    });
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(estimateTokens(c.content)).toBeLessThanOrEqual(300);
    // Neighbouring windows share words.
    const firstWords = chunks[0]?.content.split(' ') ?? [];
    const secondWords = chunks[1]?.content.split(' ') ?? [];
    expect(secondWords.some((w) => firstWords.slice(-60).includes(w))).toBe(true);
  });

  it('reads front matter from knowledge files', () => {
    const parsed = parseFrontMatter(
      '---\ntype: project\ntitle: Expense Tracker\n---\n# Body\n\nText',
    );
    expect(parsed.type).toBe('project');
    expect(parsed.title).toBe('Expense Tracker');
    expect(parsed.body.trim().startsWith('# Body')).toBe(true);
  });
});

describe('ranking (FR-3.4)', () => {
  it('computes cosine similarity', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 1], [1, -1])).toBeCloseTo(0);
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
  });

  it('returns top-K by similarity from a fixed set of vectors, dropping weak matches', () => {
    const items = [
      { id: 'a', embedding: [1, 0, 0] },
      { id: 'b', embedding: [0.9, 0.1, 0] },
      { id: 'c', embedding: [0, 1, 0] },
      { id: 'd', embedding: [0.5, 0.5, 0.7] },
    ];
    const ranked = rankByCosine([1, 0, 0], items, 2, 0.55);
    expect(ranked.map((r) => r.id)).toEqual(['a', 'b']);
    // "b" is 0.994 similar to the query, so only a threshold above that leaves "a" alone.
    expect(rankByCosine([1, 0, 0], items, 5, 0.995).map((r) => r.id)).toEqual(['a']);
  });

  it('ranks the React project first for a React job (fake embeddings over the demo resume)', async () => {
    const llm = new FakeLLM({ embeddingDim: 768 });
    const chunks = chunkMarkdown(demoResume());
    const docVectors = await llm.embed(
      chunks.map((c) => `${c.title}\n${c.content}`),
      'document',
    );
    const [query] = await llm.embed(
      [
        'Software Engineer Intern at Acme Labs. Requirements: React, TypeScript, REST APIs, PostgreSQL, Docker.',
      ],
      'query',
    );
    const ranked = rankByCosine(
      query ?? [],
      chunks.map((c, i) => ({ ...c, embedding: docVectors[i] ?? [] })),
      3,
      0.55,
    );
    expect(ranked[0]?.title).toBe('Campus Helpdesk App');
    // The Expense Tracker shares fewer skills with this job, so it falls below the top results.
    expect(ranked.map((r) => r.title)).not.toContain('Hackathon Winner');
  });

  it('fake embedding vectors are unit length or zero', () => {
    const v = skillVector('react react typescript', 768);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1);
    expect(skillVector('no skills here', 768).every((x) => x === 0)).toBe(true);
  });
});
