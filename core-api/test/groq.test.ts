import { describe, expect, it } from 'vitest';
import { createGroqClient } from '../src/llm/groq';
import { hashEmbedding } from '../src/llm/localEmbedding';
import { loadEnv } from '../src/env';
import { isRateLimitError } from '../src/llm/rateLimiter';

const base = {
  CORE_API_TOKEN: 't',
  LLM_PROVIDER: 'groq',
  GROQ_API_KEY: 'k',
  GROQ_MODEL: 'm1',
  GROQ_GROUNDING_MODEL: 'm2',
};
const req = {
  task: 'ground' as const,
  temperature: 0,
  prompt: 'hi',
  input: { sentences: [], sources: [] },
};

describe('groq provider', () => {
  it('needs only Groq keys, not Gemini ones', () => {
    expect(() => loadEnv({ ...base })).not.toThrow();
    expect(() => loadEnv({ ...base, GROQ_API_KEY: '' })).toThrow(/GROQ_API_KEY/);
  });

  it('sends a JSON-mode chat request with the right model and returns the content', async () => {
    let seen: { url: string; body: Record<string, unknown>; auth: string } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = {
        url,
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
        auth: (init.headers as Record<string, string>).authorization ?? '',
      };
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }));
    }) as unknown as typeof fetch;
    const client = createGroqClient({
      apiKey: 'k',
      models: { generate: 'big', grounding: 'small' },
      embeddingDim: 768,
      fetchImpl,
    });
    expect(await client.generateJson(req)).toBe('{"ok":true}');
    expect(seen?.url).toContain('/chat/completions');
    expect(seen?.body.model).toBe('small');
    expect(seen?.body.response_format).toEqual({ type: 'json_object' });
    expect(seen?.auth).toBe('Bearer k');
  });

  it('keeps the HTTP status on errors so 429 triggers the backoff', async () => {
    const fetchImpl = (async () =>
      new Response('slow down', { status: 429 })) as unknown as typeof fetch;
    const client = createGroqClient({
      apiKey: 'k',
      models: { generate: 'a', grounding: 'b' },
      embeddingDim: 768,
      fetchImpl,
    });
    const err = await client.generateJson(req).catch((e: unknown) => e);
    expect(isRateLimitError(err)).toBe(true);
  });
});

describe('local keyword embeddings', () => {
  it('has the right size, is normalised and is deterministic', () => {
    const v = hashEmbedding('React and TypeScript engineer', 768);
    expect(v).toHaveLength(768);
    expect(Math.hypot(...v)).toBeCloseTo(1, 5);
    expect(hashEmbedding('React and TypeScript engineer', 768)).toEqual(v);
  });

  it('ranks overlapping text above unrelated text', () => {
    const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
    const q = hashEmbedding('senior react typescript frontend developer', 768);
    const near = hashEmbedding('built react typescript dashboards as a frontend developer', 768);
    const far = hashEmbedding('cooking pasta with tomatoes and basil', 768);
    expect(dot(q, near)).toBeGreaterThan(dot(q, far));
  });
});
