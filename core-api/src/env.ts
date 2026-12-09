import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { loadDotEnv } from './lib/dotenv';

const boolFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z.object({
  DEMO_MODE: boolFlag,
  TZ: z.string().default('Asia/Kolkata'),
  // Folder for the embedded database (created on first run). Relative paths are from the repo
  // root. Empty means the per-user app-data folder (see defaultDataRoot), which is never synced.
  DATA_DIR: z.string().default(''),
  CORE_API_PORT: z.coerce.number().int().positive().default(4000),
  CORE_API_TOKEN: z.string().default(''),
  // builtin: the API runs the daily schedule itself. n8n: n8n runs it ("Run now" goes to n8n).
  // off: nothing runs on a schedule; use the dashboard's "Run now" buttons.
  SCHEDULER: z.enum(['builtin', 'n8n', 'off']).default('builtin'),
  // What to clear every time the API starts: jobs (default), all (also resume + settings), off.
  RESET_ON_START: z.enum(['jobs', 'all', 'off']).default('jobs'),
  N8N_INTERNAL_URL: z.string().default('http://localhost:5678'),
  ADZUNA_APP_ID: z.string().default(''),
  ADZUNA_APP_KEY: z.string().default(''),
  JOOBLE_API_KEY: z.string().default(''),
  ENABLED_SOURCES: z.string().default('greenhouse,lever,ashby,arbeitnow,remoteok'),
  // Which hosted model answers: gemini or groq (both have free tiers).
  LLM_PROVIDER: z.enum(['gemini', 'groq']).default('gemini'),
  // Backup model used when LLM_PROVIDER hits its rate limit: auto (the other provider, if its key
  // is set), gemini, groq or off.
  LLM_FALLBACK_PROVIDER: z.enum(['auto', 'gemini', 'groq', 'off']).default('auto'),
  GROQ_API_KEY: z.string().default(''),
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_GROUNDING_MODEL: z.string().default('openai/gpt-oss-20b'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default(''),
  GEMINI_GROUNDING_MODEL: z.string().default(''),
  GEMINI_EMBEDDING_MODEL: z.string().default(''),
  // The database column is vector(768); Gemini embeddings are asked for this many dimensions.
  EMBEDDING_DIM: z.coerce
    .number()
    .int()
    .refine((n) => n === 768, 'EMBEDDING_DIM must be 768 (the size of the stored vectors)')
    .default(768),
  LLM_MAX_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(10),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_CHAT_ID: z.string().default(''),
  LOG_LEVEL: z.string().default('info'),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {}

// The database must live on a plain local disk. Cloud-synced folders (OneDrive, Dropbox, iCloud,
// Google Drive) turn the files into placeholders and lock them while syncing, and the embedded
// Postgres then cannot open them. So the default is the per-user app-data folder:
//   Windows  %LOCALAPPDATA%\job-hunt-agent
//   macOS    ~/Library/Application Support/job-hunt-agent
//   Linux    $XDG_DATA_HOME/job-hunt-agent (or ~/.local/share/job-hunt-agent)
export function defaultDataRoot(source: NodeJS.ProcessEnv = process.env): string {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(source.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'job-hunt-agent');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'job-hunt-agent');
  }
  return path.join(source.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'job-hunt-agent');
}

// Where demo mode keeps its data, separate from your real data.
export const demoDataDir = (source: NodeJS.ProcessEnv = process.env) =>
  path.join(defaultDataRoot(source), 'demo');

// True when a path is inside a folder that a sync client manages.
export function isSyncedFolder(dir: string): boolean {
  return /[\\/](OneDrive( - [^\\/]+)?|Dropbox|Google Drive|iCloud ?Drive|Mobile Documents)[\\/]/i.test(
    `${dir}/`,
  );
}

// Everything the real (non-demo) API needs. Demo mode runs with none of these.
// Telegram keys are optional: without a bot token digests go to demo-output/telegram.log, and
// with a token but no chat ID the bot runs in setup mode and answers /start with the chat ID.
const REQUIRED_KEYS = ['CORE_API_TOKEN'] as const;
const GEMINI_KEYS = [
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'GEMINI_GROUNDING_MODEL',
  'GEMINI_EMBEDDING_MODEL',
] as const;
const GROQ_KEYS = ['GROQ_API_KEY', 'GROQ_MODEL', 'GROQ_GROUNDING_MODEL'] as const;

export interface LoadEnvOptions {
  // false for commands that only touch the database (db:migrate, db:seed).
  requireKeys?: boolean;
}

// Validates the environment. Throws EnvError with a readable list of problems.
export function loadEnv(
  source: NodeJS.ProcessEnv = process.env,
  options: LoadEnvOptions = {},
): Env {
  if (source === process.env) loadDotEnv();
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new EnvError(`Invalid configuration:\n${lines}`);
  }
  const env = parsed.data;
  if (!env.DEMO_MODE && options.requireKeys !== false) {
    const needed = [
      ...REQUIRED_KEYS,
      ...(env.LLM_PROVIDER === 'groq' ? GROQ_KEYS : GEMINI_KEYS),
    ] as const;
    const missing = needed.filter((key) => !env[key]);
    if (missing.length) {
      const lines = missing.map((k) => `  - ${k} is required (or set DEMO_MODE=true)`).join('\n');
      throw new EnvError(`Invalid configuration:\n${lines}`);
    }
  }
  if (env.DEMO_MODE) {
    // Demo defaults so the app starts with no configuration at all. Demo data lives in its own
    // folder, so a demo run never touches your real resume, settings or jobs.
    return {
      ...env,
      DATA_DIR: demoDataDir(source),
      CORE_API_TOKEN: env.CORE_API_TOKEN || 'demo-token-not-secret',
    };
  }
  if (!env.DATA_DIR.trim()) return { ...env, DATA_DIR: path.join(defaultDataRoot(source), 'data') };
  return env;
}

export function enabledSources(env: Env): string[] {
  return env.ENABLED_SOURCES.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
