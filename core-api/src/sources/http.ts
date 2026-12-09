import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { HttpClient } from './types';

export interface HttpOptions {
  timeoutMs?: number; // SPEC: 15 seconds
  retries?: number; // SPEC: retry twice on 429 or 5xx
  backoffMs?: number; // first retry waits this long, then doubles
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class HttpError extends AppError {
  constructor(
    public readonly upstreamStatus: number,
    host: string,
  ) {
    // The message never includes the full URL: some URLs carry API keys.
    super(502, 'UPSTREAM_HTTP', `HTTP ${upstreamStatus} from ${host}`);
    this.name = 'HttpError';
  }
}

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createHttpClient(options: HttpOptions = {}): HttpClient {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const retries = options.retries ?? 2;
  const backoffMs = options.backoffMs ?? 1_000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? sleepFor;

  return {
    async requestJson(method, url, body) {
      const host = new URL(url).host;
      for (let attempt = 0; ; attempt += 1) {
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method,
            headers: {
              Accept: 'application/json',
              'User-Agent': USER_AGENT,
              ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (err) {
          // Timeouts, resets and DNS hiccups get the same retries as a 5xx answer.
          if (attempt < retries) {
            const wait = backoffMs * 2 ** attempt;
            logger.warn(
              { host, attempt, wait, reason: err instanceof Error ? err.name : String(err) },
              'source request did not complete, retrying',
            );
            await sleep(wait);
            continue;
          }
          throw new AppError(
            502,
            'UPSTREAM_UNREACHABLE',
            `Could not reach ${host}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        if (response.ok) return response.json();
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < retries) {
          const wait = retryWait(response, backoffMs * 2 ** attempt);
          logger.warn(
            { host, status: response.status, attempt, wait },
            'source request failed, retrying',
          );
          await sleep(wait);
          continue;
        }
        throw new HttpError(response.status, host);
      }
    },
  };
}

// A generic client name; no personal details go to job sites.
const USER_AGENT = 'job-hunt-agent/1.0 (+self-hosted)';
const MAX_RETRY_AFTER_MS = 30_000;

// Honours Retry-After (seconds or an HTTP date) when the server sends one, up to 30 seconds.
function retryWait(response: Response, fallback: number): number {
  const header = response.headers.get('retry-after');
  if (!header) return fallback;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Math.max(0, new Date(header).getTime() - Date.now());
  if (!Number.isFinite(ms)) return fallback;
  return Math.min(Math.max(ms, fallback), MAX_RETRY_AFTER_MS);
}
