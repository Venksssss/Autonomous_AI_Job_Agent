import { timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AppContext } from './context';
import { unauthorized } from './lib/errors';
import { adminRoutes } from './routes/admin';
import { jobRoutes } from './routes/jobs';
import { pipelineRoutes } from './routes/pipeline';
import { sendError } from './routes/util';
import { WorkflowRunner } from './pipeline/workflows';

const tokenMatches = (given: string, expected: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

// Builds the Express app. Every route except GET /health needs the x-api-token header (SPEC).
export function createApp(
  ctx: AppContext,
  runner: WorkflowRunner = new WorkflowRunner(ctx),
): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.raw({ type: 'application/pdf', limit: '15mb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'GET' && req.path === '/health') return next();
    const header = req.header('x-api-token') ?? '';
    if (!tokenMatches(header, ctx.env.CORE_API_TOKEN)) return next(unauthorized());
    return next();
  });

  app.use(adminRoutes(ctx, runner));
  app.use(jobRoutes(ctx));
  app.use(pipelineRoutes(ctx));

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such route' } });
  });

  // Express calls this for errors passed to next(err) and for body-parse failures.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res
        .status(400)
        .json({ error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
      return;
    }
    sendError(err, res);
  });

  return app;
}
