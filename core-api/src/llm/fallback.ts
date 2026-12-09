import { isRateLimitError, isTransientError, LlmRateLimitError } from './rateLimiter';
import type { LlmClient, LlmRequest } from './types';

export interface FallbackOptions {
  // How long to skip the primary after it hit its limit, so every call does not wait for a 429.
  cooldownMs?: number;
  now?: () => number;
  onSwitch?: (reason: string) => void;
}

const shouldSwitch = (err: unknown): boolean =>
  err instanceof LlmRateLimitError || isRateLimitError(err) || isTransientError(err);

// Answers from `primary`; when it reports a rate limit / quota error (or is down), the same request
// goes to `secondary`. Embeddings never switch: the two providers produce vectors in different
// spaces, so mixing them would break retrieval against the stored knowledge-base vectors.
export function withFallback(
  primary: LlmClient,
  secondary: LlmClient,
  options: FallbackOptions = {},
): LlmClient {
  const cooldown = options.cooldownMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  let primaryBlockedUntil = 0;

  return {
    models: primary.models,
    ...(primary.maxMinSimilarity !== undefined
      ? { maxMinSimilarity: primary.maxMinSimilarity }
      : {}),
    async generateJson(req: LlmRequest): Promise<string> {
      if (now() >= primaryBlockedUntil) {
        try {
          return await primary.generateJson(req);
        } catch (err) {
          if (!shouldSwitch(err)) throw err;
          primaryBlockedUntil = now() + cooldown;
          options.onSwitch?.(err instanceof Error ? err.message : String(err));
        }
      }
      return secondary.generateJson(req);
    },
    embed: (texts, kind) => primary.embed(texts, kind),
  };
}
