import { AppError, errorMessage } from '../lib/errors';
import type { LlmClient, LlmRequest, LlmModels } from './types';

export class LlmRateLimitError extends AppError {
  constructor() {
    super(429, 'LLM_RATE_LIMITED', 'AI model rate limit still hit after backoff; try again later');
    this.name = 'LlmRateLimitError';
  }
}

export const isRateLimitError = (err: unknown): boolean => {
  const status = (err as { status?: number } | null)?.status;
  const message = errorMessage(err);
  return status === 429 || /\b429\b|RESOURCE_EXHAUSTED|rate limit/i.test(message);
};

// Errors worth one more try: Gemini "overloaded" 5xx answers and dropped connections.
export const isTransientError = (err: unknown): boolean => {
  const status = (err as { status?: number } | null)?.status;
  if (typeof status === 'number' && status >= 500 && status <= 504) return true;
  const message = errorMessage(err);
  return /\b50[0234]\b|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|fetch failed|network/i.test(
    message,
  );
};

export interface RateLimitOptions {
  requestsPerMinute: number; // LLM_MAX_REQUESTS_PER_MINUTE
  backoffMs?: number[]; // SPEC: 2 s, 4 s, 8 s, then give up for that job
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

// Spaces calls evenly across the minute (shared by every caller: pipeline, dashboard, Telegram),
// retries 429s with exponential backoff and retries transient server/network errors.
export function withRateLimit(client: LlmClient, options: RateLimitOptions): LlmClient {
  const interval = 60_000 / options.requestsPerMinute;
  const backoff = options.backoffMs ?? [2_000, 4_000, 8_000];
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? (() => Date.now());
  let nextAllowed = 0;

  // Takes the next free slot before waiting, so concurrent callers queue one interval apart
  // instead of all waking at the same moment.
  const reserveSlot = async () => {
    const slot = Math.max(now(), nextAllowed);
    nextAllowed = slot + interval;
    const wait = slot - now();
    if (wait > 0) await sleep(wait);
  };

  const paced = async <T>(call: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt += 1) {
      await reserveSlot();
      try {
        return await call();
      } catch (err) {
        const rateLimited = isRateLimitError(err);
        if (!rateLimited && !isTransientError(err)) throw err;
        const delay = backoff[attempt];
        if (delay === undefined) {
          if (rateLimited) throw new LlmRateLimitError();
          throw err;
        }
        if (rateLimited) {
          // Everyone backs off, not only this caller: the quota is shared. The wait itself
          // happens in reserveSlot on the next attempt.
          nextAllowed = Math.max(nextAllowed, now() + delay);
        } else {
          await sleep(delay);
        }
      }
    }
  };

  return {
    models: client.models as LlmModels,
    ...(client.maxMinSimilarity !== undefined ? { maxMinSimilarity: client.maxMinSimilarity } : {}),
    generateJson: (req: LlmRequest) => paced(() => client.generateJson(req)),
    embed: (texts, kind) => paced(() => client.embed(texts, kind)),
  };
}
