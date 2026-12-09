import fs from 'node:fs';
import path from 'node:path';
import { InputFile, type Api } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import { DEMO_OUTPUT_DIR } from '../lib/paths';

export type InlineButton = InlineKeyboardButton;

export interface OutgoingMessage {
  text: string; // Telegram HTML parse mode; callers escape job text
  buttons?: InlineButton[][];
}

// Anything that can deliver a message to the user. The real one is Telegram; demo mode writes a log.
export interface Notifier {
  sendMessage(message: OutgoingMessage): Promise<void>;
  sendTextFile(filename: string, content: string, caption: string): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Seconds Telegram asks us to wait after a 429, if the error is one.
function retryAfterSeconds(err: unknown): number | null {
  const e = err as { error_code?: number; parameters?: { retry_after?: number } };
  if (e?.error_code !== 429) return null;
  return e.parameters?.retry_after ?? 1;
}

const MAX_RETRY_WAIT_S = 60;

// Telegram notifier. Messages go out one at a time, at least 50 ms apart (SPEC rate limit
// guidance), and a 429 "Too Many Requests" waits the time Telegram asks for and tries again.
export function createTelegramNotifier(
  api: Pick<Api, 'sendMessage' | 'sendDocument'>,
  chatId: string,
  options: { minGapMs?: number; sleep?: (ms: number) => Promise<void>; maxAttempts?: number } = {},
): Notifier {
  const gap = options.minGapMs ?? 50;
  const wait = options.sleep ?? sleep;
  const maxAttempts = options.maxAttempts ?? 3;
  let last = 0;
  let queue: Promise<unknown> = Promise.resolve();

  const send = <T>(fn: () => Promise<T>): Promise<T> => {
    const task = queue.then(async () => {
      for (let attempt = 1; ; attempt++) {
        const elapsed = Date.now() - last;
        if (last > 0 && elapsed < gap) await wait(gap - elapsed);
        last = Date.now();
        try {
          return await fn();
        } catch (err) {
          const retryAfter = retryAfterSeconds(err);
          if (retryAfter === null || attempt >= maxAttempts || retryAfter > MAX_RETRY_WAIT_S) {
            throw err;
          }
          await wait(retryAfter * 1000);
        }
      }
    });
    // The next message waits for this one, whether it worked or not.
    queue = task.catch(() => undefined);
    return task;
  };

  return {
    async sendMessage({ text, buttons }) {
      await send(() =>
        api.sendMessage(chatId, text, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
        }),
      );
    },
    async sendTextFile(filename, content, caption) {
      await send(() =>
        api.sendDocument(chatId, new InputFile(Buffer.from(content, 'utf8'), filename), {
          caption,
        }),
      );
    },
  };
}

// Keeps the in-memory copy small in a long-running process; the log file has everything.
const MAX_KEPT_MESSAGES = 500;

// Demo and test notifier: keeps messages in memory and appends them to demo-output/telegram.log.
export function createFakeNotifier(
  options: { logFile?: string | null } = {},
): Notifier & { messages: OutgoingMessage[] } {
  const logFile =
    options.logFile === undefined ? path.join(DEMO_OUTPUT_DIR, 'telegram.log') : options.logFile;
  const messages: OutgoingMessage[] = [];
  const keep = (message: OutgoingMessage) => {
    messages.push(message);
    if (messages.length > MAX_KEPT_MESSAGES)
      messages.splice(0, messages.length - MAX_KEPT_MESSAGES);
  };
  const write = (line: string) => {
    if (!logFile) return;
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `${line}\n`, 'utf8');
  };
  return {
    messages,
    async sendMessage(message) {
      keep(message);
      const buttons = message.buttons
        ?.flat()
        .map((b) => b.text)
        .join(' | ');
      write(
        `--- message ---\n${stripTags(message.text)}${buttons ? `\n[buttons: ${buttons}]` : ''}`,
      );
    },
    async sendTextFile(filename, content, caption) {
      keep({ text: `${caption}\n(file ${filename})` });
      write(`--- file ${filename} ---\n${content}`);
    },
  };
}

const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
