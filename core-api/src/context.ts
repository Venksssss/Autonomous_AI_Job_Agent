import { Bot } from 'grammy';
import { createDb, type Db } from './db/client';
import type { Env } from './env';
import { createGeminiClient } from './llm/gemini';
import { createGroqClient } from './llm/groq';
import { FakeLLM } from './llm/fake';
import { withFallback } from './llm/fallback';
import { withRateLimit } from './llm/rateLimiter';
import type { LlmClient } from './llm/types';
import { createFixtureHttp } from './sources/demo-http';
import { createHttpClient } from './sources/http';
import type { HttpClient } from './sources/types';
import { createFakeNotifier, createTelegramNotifier, type Notifier } from './telegram/notifier';

// How the Telegram side is set up:
// - 'off': no bot token (or demo mode); digests go to demo-output/telegram.log.
// - 'setup': bot token but no chat ID; the bot only answers /start with the chat ID.
// - 'ready': bot token and chat ID; full bot and real digests.
export type TelegramMode = 'off' | 'setup' | 'ready';

// Everything the routes and services need. Built once at startup.
export interface AppContext {
  env: Env;
  db: Db;
  closeDb: () => Promise<void>;
  llm: LlmClient;
  http: HttpClient;
  notifier: Notifier;
  // Present when a Telegram token is configured and demo mode is off.
  bot: Bot | null;
  telegram: TelegramMode;
  demo: boolean;
  sourceKeys: Record<string, string | undefined>;
}

export function telegramMode(env: Env): TelegramMode {
  if (env.DEMO_MODE || !env.TELEGRAM_BOT_TOKEN) return 'off';
  return env.TELEGRAM_CHAT_ID ? 'ready' : 'setup';
}

export async function createContext(env: Env, dataDir: string = env.DATA_DIR): Promise<AppContext> {
  const { db, close } = await createDb(dataDir);
  try {
    return { ...buildServices(env), env, db, closeDb: close };
  } catch (err) {
    // Do not leave the database folder locked if the rest of the setup fails.
    await close();
    throw err;
  }
}

function buildServices(env: Env): Omit<AppContext, 'env' | 'db' | 'closeDb'> {
  // Demo mode answers from fixtures, so placeholder keys are enough to build the requests.
  const sourceKeys = env.DEMO_MODE
    ? { ADZUNA_APP_ID: 'demo', ADZUNA_APP_KEY: 'demo', JOOBLE_API_KEY: 'demo' }
    : {
        ADZUNA_APP_ID: env.ADZUNA_APP_ID,
        ADZUNA_APP_KEY: env.ADZUNA_APP_KEY,
        JOOBLE_API_KEY: env.JOOBLE_API_KEY,
      };

  if (env.DEMO_MODE) {
    return {
      llm: new FakeLLM({ embeddingDim: env.EMBEDDING_DIM }),
      http: createFixtureHttp(),
      notifier: createFakeNotifier(),
      bot: null,
      telegram: 'off',
      demo: true,
      sourceKeys,
    };
  }

  const buildProvider = (name: 'gemini' | 'groq'): LlmClient =>
    name === 'groq'
      ? createGroqClient({
          apiKey: env.GROQ_API_KEY,
          models: { generate: env.GROQ_MODEL, grounding: env.GROQ_GROUNDING_MODEL },
          embeddingDim: env.EMBEDDING_DIM,
        })
      : createGeminiClient({
          apiKey: env.GEMINI_API_KEY,
          models: {
            generate: env.GEMINI_MODEL,
            grounding: env.GEMINI_GROUNDING_MODEL,
            embedding: env.GEMINI_EMBEDDING_MODEL,
          },
          embeddingDim: env.EMBEDDING_DIM,
        });
  const configured = (name: 'gemini' | 'groq'): boolean =>
    name === 'groq'
      ? Boolean(env.GROQ_API_KEY)
      : Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL && env.GEMINI_GROUNDING_MODEL);

  const primaryName = env.LLM_PROVIDER;
  const otherName = primaryName === 'groq' ? 'gemini' : 'groq';
  const fallbackName =
    env.LLM_FALLBACK_PROVIDER === 'off'
      ? null
      : env.LLM_FALLBACK_PROVIDER === 'auto'
        ? otherName
        : env.LLM_FALLBACK_PROVIDER;
  const useFallback =
    fallbackName !== null && fallbackName !== primaryName && configured(fallbackName);

  const limit = (client: LlmClient, backoffMs?: number[]) =>
    withRateLimit(client, {
      requestsPerMinute: env.LLM_MAX_REQUESTS_PER_MINUTE,
      ...(backoffMs ? { backoffMs } : {}),
    });
  // With a backup available, do not sit through backoff on the primary: switch right away.
  const llm =
    useFallback && fallbackName
      ? withFallback(limit(buildProvider(primaryName), []), limit(buildProvider(fallbackName)), {
          onSwitch: (reason) =>
            console.warn(`[llm] ${primaryName} limit reached, using ${fallbackName}: ${reason}`),
        })
      : limit(buildProvider(primaryName));
  const telegram = telegramMode(env);
  const bot = telegram === 'off' ? null : new Bot(env.TELEGRAM_BOT_TOKEN);
  const notifier =
    bot && telegram === 'ready'
      ? createTelegramNotifier(bot.api, env.TELEGRAM_CHAT_ID)
      : createFakeNotifier();
  return {
    llm,
    http: createHttpClient(),
    notifier,
    bot,
    telegram,
    demo: false,
    sourceKeys,
  };
}
