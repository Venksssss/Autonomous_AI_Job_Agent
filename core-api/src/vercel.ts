import express, { type NextFunction, type Request, type Response } from 'express';
import { createApp } from './app';
import { createContext } from './context';
import { MEMORY_DATA_DIR } from './db/client';
import { runMigrations } from './db/migrate';
import { seedDefaults } from './db/seed';
import { loadEnv } from './env';
import { errorMessage } from './lib/errors';
import { logger } from './lib/logger';

// Vercel entry point. The normal entry (index.ts) is a long-running process: it listens on
// 127.0.0.1, runs the scheduler and Telegram polling, and keeps its database on local disk.
// None of that fits a serverless function, so here the app is exported instead, with:
//  - an in-memory database (data lives only as long as the warm function instance),
//  - no scheduler and no Telegram bot,
//  - the /api prefix tolerated, because routes have no prefix of their own.
// Set API_TRUST_SAME_ORIGIN=true to let the dashboard call the API without the x-api-token
// header (the browser has no way to hold the token). Only turn it on behind Vercel Authentication.

let ready: Promise<express.Express> | undefined;

async function init(): Promise<express.Express> {
  const env = loadEnv(process.env);
  const ctx = await createContext({ ...env, DATA_DIR: MEMORY_DATA_DIR }, MEMORY_DATA_DIR);
  await runMigrations(ctx.db);
  await seedDefaults(ctx.db);
  return createApp(ctx);
}

const trustSameOrigin = process.env.API_TRUST_SAME_ORIGIN === 'true';

const app = express();

app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/api?')) {
    req.url = req.url.slice('/api'.length) || '/';
  }
  // Same-origin browser calls from the dashboard get the token added here.
  if (trustSameOrigin && req.header('sec-fetch-site') === 'same-origin') {
    req.headers['x-api-token'] = process.env.CORE_API_TOKEN ?? '';
  }
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  ready ??= init();
  ready.then(
    (inner) => inner(req, res, next),
    (err: unknown) => {
      ready = undefined; // try again on the next request
      logger.error({ reason: errorMessage(err) }, 'start-up failed');
      res.status(500).json({
        error: { code: 'STARTUP_FAILED', message: errorMessage(err) },
      });
    },
  );
});

export default app;
