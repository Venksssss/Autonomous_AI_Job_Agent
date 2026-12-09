import type { AppContext } from '../context';
import { AppError, errorMessage } from '../lib/errors';
import { logger } from '../lib/logger';
import { sendDailyDigest } from '../services/digest';
import { sendWeeklySummary } from '../services/insights';
import { finishRun, setRunCount, startRun } from '../services/runs';
import { getSettings } from '../settings/service';
import { runDailyPipeline } from './daily';

// The three workflows the dashboard's "Run now" buttons and the scheduler start.
export const WORKFLOWS = ['daily_pipeline', 'daily_digest', 'weekly_summary'] as const;
export type WorkflowName = (typeof WORKFLOWS)[number];

export interface RunOptions {
  // Scheduled runs honour /pause; a manual "Run now" from the dashboard does too for the pipeline.
  scheduled?: boolean;
}

// Runs one workflow to completion in this process. Every path records a row in `runs`.
export async function runWorkflow(
  ctx: AppContext,
  name: WorkflowName,
  options: RunOptions = {},
): Promise<void> {
  if (name === 'daily_pipeline') {
    // The pipeline sends its own Telegram updates, one per batch of analysed jobs.
    await runDailyPipeline(ctx);
    return;
  }
  const run = await startRun(ctx.db, name);
  const errors: string[] = [];
  try {
    const settings = await getSettings(ctx.db);
    if (options.scheduled && settings.paused) {
      errors.push('paused: scheduled run skipped');
      return;
    }
    if (name === 'daily_digest') {
      // The pipeline already sent its matches batch by batch; the scheduled digest only picks up
      // leftovers (for example a card that failed to send) and stays quiet when there are none.
      const result = await sendDailyDigest({
        db: ctx.db,
        notifier: ctx.notifier,
        settings,
        quietWhenEmpty: Boolean(options.scheduled),
      });
      await setRunCount(ctx.db, run.id, 'digest_sent', result.sent);
    } else {
      await sendWeeklySummary({ db: ctx.db, notifier: ctx.notifier });
    }
  } catch (err) {
    errors.push(`${name}: ${errorMessage(err)}`);
  } finally {
    await finishRun(ctx.db, run.id, errors).catch((err: unknown) =>
      logger.error({ runId: run.id, reason: errorMessage(err) }, 'could not close run'),
    );
  }
}

// Runs workflows one at a time, in the order they were asked for. The embedded database and the
// Gemini rate limit are both single-lane, so running two pipelines at once would only slow both.
export class WorkflowRunner {
  private chain: Promise<void> = Promise.resolve();
  private readonly pending = new Set<WorkflowName>();
  private current: WorkflowName | null = null;

  constructor(private readonly ctx: AppContext) {}

  get active(): WorkflowName | null {
    return this.current;
  }

  isBusyWith(name: WorkflowName): boolean {
    return this.pending.has(name);
  }

  // Queues a workflow. Throws 409 if the same workflow is already queued or running.
  enqueue(name: WorkflowName, options: RunOptions = {}): Promise<void> {
    if (this.pending.has(name)) {
      throw new AppError(409, 'ALREADY_RUNNING', `${name} is already running or queued.`);
    }
    this.pending.add(name);
    const job = this.chain.then(async () => {
      this.current = name;
      logger.info({ workflow: name, scheduled: Boolean(options.scheduled) }, 'workflow started');
      try {
        await runWorkflow(this.ctx, name, options);
      } catch (err) {
        logger.error({ workflow: name, reason: errorMessage(err) }, 'workflow failed');
      } finally {
        this.current = null;
        this.pending.delete(name);
        logger.info({ workflow: name }, 'workflow finished');
      }
    });
    this.chain = job;
    return job;
  }

  // Resolves when everything queued so far has finished (used on shutdown and in tests).
  idle(): Promise<void> {
    return this.chain;
  }
}
