import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { badRequest, AppError } from '../lib/errors';
import { logger } from '../lib/logger';

// Express 4 does not catch rejected promises from handlers; this does.
export const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

// Validates a request body, query or params with Zod and returns the typed value.
export function parse<S extends z.ZodTypeAny>(
  schema: S,
  value: unknown,
  label = 'request',
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first?.path.join('.') || label;
    throw badRequest(`${where}: ${first?.message ?? 'invalid value'}`, 'VALIDATION_ERROR');
  }
  return result.data;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function sendError(err: unknown, res: Response): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  // body-parser errors carry their own status, e.g. 413 for an upload over the size limit.
  const parserError = err as { type?: string; status?: number; limit?: number } | null;
  if (parserError?.type === 'entity.too.large') {
    const mb = parserError.limit ? Math.round(parserError.limit / 1024 / 1024) : null;
    res.status(413).json({
      error: {
        code: 'TOO_LARGE',
        message: mb ? `The upload is too large (limit ${mb} MB).` : 'The upload is too large.',
      },
    });
    return;
  }
  if (
    typeof parserError?.status === 'number' &&
    parserError.status >= 400 &&
    parserError.status < 500
  ) {
    res.status(parserError.status).json({
      error: { code: 'BAD_REQUEST', message: errorText(err) },
    });
    return;
  }
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'unhandled error');
  res.status(500).json({
    error: { code: 'INTERNAL', message: 'Something went wrong. Check the core-api logs.' },
  });
}
