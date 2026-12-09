import type { Server } from 'node:http';
import type { Bot } from 'grammy';
import { createApp } from './app';
import { createContext, type AppContext } from './context';
import { DbOpenError } from './db/client';
import { runMigrations } from './db/migrate';
import { resetOnStart } from './db/reset';
import { seedDefaults } from './db/seed';
import { reindexKnowledge } from './services/profile';
import { loadEnv, enabledSources, EnvError } from './env';
import { errorMessage } from './lib/errors';
import { logger, setLogLevel } from './lib/logger';
import { trustSystemCertificates } from './lib/trust';
import { startScheduler, type Scheduler } from './pipeline/scheduler';
import { WorkflowRunner } from './pipeline/workflows';
import { registerBotHandlers, registerSetupHandlers } from './telegram/bot';
import { createDbActions } from './telegram/actions';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let shuttingDown = false;

// Long polling. If polling stops with an error (network down at start-up, or 409 because another
// copy of the bot is polling the same token), wait and start again instead of going silent.
async function keepPolling(bot: Bot): Promise<void> {
  let delay = 5_000;
  while (!shuttingDown) {
    try {
      await bot.start({
        onStart: (info) => {
          delay = 5_000;
          logger.info({ bot: info.username }, 'telegram bot polling');
        },
      });
      return; // bot.stop() was called
    } catch (err) {
      if (shuttingDown) return;
      const message = errorMessage(err);
      const conflict = message.includes('409');
      logger.error(
        {
          reason: message,
          retryInSeconds: delay / 1000,
          hint: conflict ? 'another process is polling this bot token; stop it' : undefined,
        },
        'telegram polling stopped; restarting',
      );
      await sleep(delay);
      delay = Math.min(delay * 2, 5 * 60_000);
    }
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Entry point: validates config, prepares the database, starts the HTTP API, the scheduler and,
// when configured, the Telegram bot (long polling).
async function main(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    if (err instanceof EnvError) fail(err.message);
    throw err;
  }
  setLogLevel(env.LOG_LEVEL);
  trustSystemCertificates();

  let ctx: AppContext;
  try {
    ctx = await createContext(env);
  } catch (err) {
    if (err instanceof DbOpenError) fail(err.message);
    throw err;
  }

  // The database prepares itself: no separate migrate step is needed before the first start.
  try {
    await runMigrations(ctx.db);
    // Demo mode keeps its own sample data; real runs start from a clean slate by default.
    if (!env.DEMO_MODE) await resetOnStart(ctx.db, env.RESET_ON_START);
    await seedDefaults(ctx.db);
    // Chunks are keyed by embedding model, so after switching provider this re-embeds them (and
    // does nothing when nothing changed). Needs no network with the Groq provider.
    if (!env.DEMO_MODE)
      await reindexKnowledge(ctx.db, ctx.llm).catch((err: unknown) =>
        logger.warn({ reason: errorMessage(err) }, 'knowledge reindex at start-up failed'),
      );
  } catch (err) {
    await ctx.closeDb();
    fail(`Could not prepare the database: ${errorMessage(err)}`);
  }

  const runner = new WorkflowRunner(ctx);
  const app = createApp(ctx, runner);
  const server: Server = app.listen(env.CORE_API_PORT, '127.0.0.1', () => {
    logger.info(
      {
        port: env.CORE_API_PORT,
        demo: env.DEMO_MODE,
        sources: enabledSources(env),
        scheduler: env.DEMO_MODE ? 'off (demo mode)' : env.SCHEDULER,
        telegram: ctx.telegram,
      },
      'core API listening',
    );
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    const message =
      err.code === 'EADDRINUSE'
        ? `Port ${env.CORE_API_PORT} is already in use. Another copy of the API is probably running; stop it, or set CORE_API_PORT in .env.`
        : `HTTP server error: ${err.message}`;
    void ctx.closeDb().finally(() => fail(message));
  });

  let scheduler: Scheduler | null = null;
  if (!env.DEMO_MODE && env.SCHEDULER === 'builtin') {
    scheduler = startScheduler({ db: ctx.db, runner, timeZone: env.TZ });
  }

  if (ctx.bot) {
    if (ctx.telegram === 'ready') {
      registerBotHandlers(ctx.bot, { chatId: env.TELEGRAM_CHAT_ID, actions: createDbActions(ctx) });
    } else {
      registerSetupHandlers(ctx.bot);
      logger.warn(
        'TELEGRAM_CHAT_ID is empty: the bot is in setup mode. Send /start to it, put the chat ID it replies with in .env, and restart.',
      );
    }
    void keepPolling(ctx.bot);
  } else if (env.DEMO_MODE) {
    if (env.TELEGRAM_BOT_TOKEN) logger.warn('DEMO_MODE=true: the Telegram bot is not started.');
  } else {
    logger.warn(
      'TELEGRAM_BOT_TOKEN is empty: digests are written to demo-output/telegram.log instead of Telegram.',
    );
  }

  let shutdownStartedAt = 0;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      // One Ctrl+C often arrives twice (the console signals every process, and the dev runner
      // asks too). Only a second request a few seconds later means "force it".
      if (Date.now() - shutdownStartedAt < 3_000) return;
      logger.warn('forced exit');
      process.exit(1);
    }
    shuttingDown = true;
    shutdownStartedAt = Date.now();
    logger.info({ signal }, 'shutting down');
    // Never hang on shutdown: a stuck request or a long Gemini call gets 10 seconds.
    const force = setTimeout(() => {
      logger.warn('shutdown took too long; exiting');
      process.exit(1);
    }, 10_000);
    force.unref();
    void (async () => {
      scheduler?.stop();
      await ctx.bot?.stop().catch(() => undefined);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      // Closing the database cleanly is what keeps the data folder healthy.
      await ctx
        .closeDb()
        .catch((err: unknown) =>
          logger.error({ reason: errorMessage(err) }, 'database close failed'),
        );
      process.exit(0);
    })();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  // Ctrl+Break and closing the console window on Windows.
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
  process.on('SIGHUP', () => shutdown('SIGHUP'));
  // The dev runner (scripts/dev.mjs) asks over IPC: on Windows a signal would kill us outright.
  process.on('message', (message: unknown) => {
    if ((message as { type?: string } | null)?.type === 'shutdown') shutdown('dev-runner');
  });
  process.on('disconnect', () => shutdown('dev-runner gone'));
}

void main().catch((err: unknown) => {
  console.error('Start-up failed:', errorMessage(err));
  process.exit(1);
});
