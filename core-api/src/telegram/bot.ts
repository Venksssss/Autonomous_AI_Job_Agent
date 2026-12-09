import { InputFile, type Bot, type Context } from 'grammy';
import { AppError, errorMessage } from '../lib/errors';
import { escapeHtml } from '../lib/html';
import { logger } from '../lib/logger';
import { jobStatus, type JobStatus } from '../db/schema';

const JOB_STATUSES = jobStatus.enumValues;
import {
  cb,
  formatCoverLetter,
  formatJobCard,
  formatStats,
  jobButtons,
  skipReasonButtons,
  SKIP_REASONS,
  type DigestJob,
  type WeeklyData,
} from './format';

export interface CoverLetterView {
  title: string;
  company: string;
  coverLetter: string;
  bullets: { text: string }[];
  groundingPassed: boolean;
}

// What the bot can ask the rest of the system to do. Implemented against the database in actions.ts.
export interface BotActions {
  setStatus(jobId: string, to: JobStatus, note?: string): Promise<void>;
  addNote(jobId: string, note: string): Promise<void>;
  coverLetter(jobId: string): Promise<CoverLetterView | null>;
  regenerate(jobId: string): Promise<CoverLetterView | null>;
  notifiedToday(): Promise<DigestJob[]>;
  savedJobs(): Promise<DigestJob[]>;
  stats(): Promise<WeeklyData>;
  setPaused(paused: boolean): Promise<void>;
  // Optional so simple fakes still work; when it answers false the bot asks for the resume.
  hasResume?(): Promise<boolean>;
}

export interface BotConfig {
  chatId: string; // TELEGRAM_CHAT_ID: the only chat that gets answers
  actions: BotActions;
}

const userFacing = (err: unknown) =>
  err instanceof AppError ? err.message : 'Something went wrong. The error was logged.';

async function sendCoverLetter(ctx: Context, jobId: string, view: CoverLetterView): Promise<void> {
  await ctx.reply(formatCoverLetter(view), {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: 'Regenerate', callback_data: cb.regenerate(jobId) }]],
    },
  });
  const text = [
    view.title,
    view.company,
    '',
    view.coverLetter,
    '',
    ...view.bullets.map((b) => `- ${b.text}`),
  ].join('\n');
  await ctx.replyWithDocument(new InputFile(Buffer.from(text, 'utf8'), 'cover-letter.txt'));
}

const chatIdReply = (chatId: number) =>
  `Your chat ID is ${chatId}. Put it in TELEGRAM_CHAT_ID in your .env file and restart the app.`;

// A handler error must never stop polling: grammY's default handler stops the bot on any throw.
function installErrorHandler(bot: Bot): void {
  bot.catch((err) => {
    logger.error(
      { updateId: err.ctx?.update?.update_id, reason: errorMessage(err.error) },
      'telegram handler failed',
    );
    if (err.ctx?.chat) void err.ctx.reply(userFacing(err.error)).catch(() => undefined);
  });
}

// Setup mode (bot token, no TELEGRAM_CHAT_ID yet): the bot only tells you your chat ID.
export function registerSetupHandlers(bot: Bot): void {
  installErrorHandler(bot);
  bot.on('message', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    await ctx.reply(chatIdReply(ctx.chat.id));
  });
}

// Registers commands and buttons. Messages from any chat other than TELEGRAM_CHAT_ID are ignored and logged.
export function registerBotHandlers(bot: Bot, config: BotConfig): void {
  const { actions } = config;
  installErrorHandler(bot);

  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    if (chatId !== undefined && String(chatId) === config.chatId) return next();
    logger.warn({ chatId }, 'ignored update from unknown chat');
    // Setup helper: /start in a private chat replies with its ID so the user can copy it into .env.
    if (
      ctx.message?.text?.startsWith('/start') &&
      chatId !== undefined &&
      ctx.chat?.type === 'private'
    ) {
      await ctx.reply(chatIdReply(chatId));
    }
    return undefined;
  });

  bot.command('start', async (ctx) => {
    const ready = (await actions.hasResume?.()) ?? true;
    await ctx.reply(
      'Job Hunt Agent is connected. You will get a digest each morning. Use /today, /saved, /stats, /status, /pause and /resume.',
    );
    if (!ready)
      await ctx.reply(
        'First step: upload your resume on the dashboard (http://127.0.0.1:5173). Nothing is collected or sent until it is there.',
      );
  });

  bot.command('today', async (ctx) => {
    const jobs = await actions.notifiedToday();
    if (jobs.length === 0) return ctx.reply('No matches were sent today yet.');
    for (const job of jobs) {
      await ctx.reply(formatJobCard(job), {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: jobButtons(job) },
      });
    }
    return undefined;
  });

  bot.command('saved', async (ctx) => {
    const jobs = await actions.savedJobs();
    if (jobs.length === 0) return ctx.reply('No saved jobs yet.');
    const lines = jobs.map(
      (j) =>
        `• ${j.score}/100 <a href="${escapeHtml(j.url)}">${escapeHtml(j.title)}</a> — ${escapeHtml(j.company)}`,
    );
    return ctx.reply(lines.join('\n'), {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
  });

  bot.command('stats', async (ctx) => {
    const data = await actions.stats();
    return ctx.reply(
      formatStats({
        fetched: data.fetched,
        scored: data.scored,
        applied: data.applied,
        interviews: data.interviews,
        offers: data.offers,
      }),
    );
  });

  bot.command('status', async (ctx) => {
    const [jobId, status] = (ctx.match ?? '').trim().split(/\s+/);
    if (!jobId || !status) return ctx.reply('Usage: /status <jobId> <status>');
    if (!(JOB_STATUSES as readonly string[]).includes(status)) {
      return ctx.reply(`Unknown status. Use one of: ${JOB_STATUSES.join(', ')}`);
    }
    try {
      await actions.setStatus(jobId, status as JobStatus);
      return ctx.reply(`Job ${jobId} is now ${status}.`);
    } catch (err) {
      return ctx.reply(userFacing(err));
    }
  });

  bot.command('pause', async (ctx) => {
    await actions.setPaused(true);
    return ctx.reply('Scheduled runs are paused. Send /resume to restart them.');
  });

  bot.command('resume', async (ctx) => {
    await actions.setPaused(false);
    return ctx.reply('Scheduled runs are back on.');
  });

  bot.callbackQuery(/^(ap|sv|sk|cl|rg|rs):/, async (ctx) => {
    const [action = '', ...rest] = (ctx.callbackQuery.data ?? '').split(':');
    const jobId = action === 'rs' ? (rest[1] ?? '') : (rest[0] ?? '');
    const original = escapeHtml(ctx.callbackQuery.message?.text ?? '');
    try {
      switch (action) {
        case 'ap':
          await actions.setStatus(jobId, 'applied');
          await ctx.answerCallbackQuery('Marked applied');
          await ctx.editMessageText(`${original}\n\n✅ Marked applied`, {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [] },
          });
          break;
        case 'sv':
          await actions.setStatus(jobId, 'saved');
          await ctx.answerCallbackQuery('Saved');
          await ctx.editMessageText(`${original}\n\n🔖 Saved`, {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[{ text: 'Applied', callback_data: cb.applied(jobId) }]],
            },
          });
          break;
        case 'sk':
          await actions.setStatus(jobId, 'skipped');
          await ctx.answerCallbackQuery('Skipped. Why?');
          await ctx.editMessageReplyMarkup({
            reply_markup: { inline_keyboard: skipReasonButtons(jobId) },
          });
          break;
        case 'rs': {
          const code = rest[0] ?? '';
          const reason = SKIP_REASONS.find((r) => r.code === code);
          if (!reason) throw new AppError(400, 'BAD_REASON', 'Unknown reason');
          await actions.addNote(jobId, `Skipped: ${reason.label}`);
          await ctx.answerCallbackQuery('Noted');
          await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } });
          break;
        }
        case 'cl': {
          const view = await actions.coverLetter(jobId);
          if (!view) {
            await ctx.answerCallbackQuery({
              text: 'No cover letter yet for this job.',
              show_alert: true,
            });
            break;
          }
          await ctx.answerCallbackQuery();
          await sendCoverLetter(ctx, jobId, view);
          break;
        }
        case 'rg': {
          await ctx.answerCallbackQuery('Regenerating… this can take a minute.');
          // Updates are handled one at a time, so a slow Gemini call would block every other
          // command. Run it in the background and reply when it is done.
          void actions
            .regenerate(jobId)
            .then(async (view) => {
              if (view) await sendCoverLetter(ctx, jobId, view);
              else await ctx.reply('Could not regenerate the cover letter for this job.');
            })
            .catch(async (err: unknown) => {
              logger.error({ jobId, reason: errorMessage(err) }, 'regenerate failed');
              await ctx.reply(userFacing(err)).catch(() => undefined);
            });
          break;
        }
      }
    } catch (err) {
      logger.error({ action, jobId, reason: errorMessage(err) }, 'button action failed');
      // The query may already be answered, or too old to answer; either way, do not throw again.
      try {
        await ctx.answerCallbackQuery({ text: userFacing(err), show_alert: true });
      } catch {
        await ctx.reply(userFacing(err)).catch(() => undefined);
      }
    }
  });
}
