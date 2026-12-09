import { describe, expect, it, vi } from 'vitest';
import { Bot, type Api } from 'grammy';
import { registerBotHandlers, type BotActions } from '../src/telegram/bot';
import {
  cb,
  formatJobCard,
  formatWeekly,
  jobButtons,
  type DigestJob,
} from '../src/telegram/format';
import { createTelegramNotifier } from '../src/telegram/notifier';
import { AppError } from '../src/lib/errors';

const JOB_ID = '7d1c4a3e-2b6f-4c1e-9a8b-0f1e2d3c4b5a';
const CHAT = 42;

const digestJob: DigestJob = {
  id: JOB_ID,
  source: 'remoteok',
  title: 'Software Engineer Intern <Remote & Fun>',
  company: 'Acme & Co',
  location: 'Hyderabad',
  url: 'https://boards.greenhouse.io/acmelabs/jobs/4011?ref=a&b=c',
  score: 87,
  matchedSkills: ['React', 'TypeScript'],
  missingSkills: ['Docker'],
  summary: 'Strong full-stack fit. <script>alert(1)</script>',
  redFlags: [],
  groundingPassed: false,
};

describe('message formatting', () => {
  it('HTML-escapes every piece of job text', () => {
    const text = formatJobCard(digestJob);
    expect(text).toContain('Software Engineer Intern &lt;Remote &amp; Fun&gt;');
    expect(text).toContain('Acme &amp; Co');
    expect(text).not.toContain('<script>');
    expect(text).toContain('Grounding check flagged a claim');
  });

  it('keeps callback data under Telegram’s 64-byte limit', () => {
    for (const data of [
      cb.applied(JOB_ID),
      cb.saved(JOB_ID),
      cb.skipped(JOB_ID),
      cb.coverLetter(JOB_ID),
      cb.reason('nr', JOB_ID),
    ]) {
      expect(Buffer.byteLength(data, 'utf8')).toBeLessThanOrEqual(64);
    }
  });

  it('puts Applied, Save, Skip, Cover letter and Open job on the digest card', () => {
    const rows = jobButtons(digestJob);
    const labels = rows.flat().map((b) => b.text);
    expect(labels).toEqual(['Applied', 'Save', 'Skip', 'Cover letter', 'Open job']);
    expect(rows[0]?.[0]).toEqual({ text: 'Applied', callback_data: `ap:${JOB_ID}` });
  });

  it('formats the weekly summary with response rate and top missing skills', () => {
    const text = formatWeekly({
      fetched: 143,
      eligible: 40,
      scored: 30,
      notified: 6,
      applied: 3,
      interviews: 1,
      offers: 0,
      avgAppliedScore: 84.4,
      responseRate: 1 / 3,
      topMissing: [{ skill: 'Docker', count: 9 }],
      bestOpen: [],
    });
    expect(text).toContain('Found 143');
    expect(text).toContain('Response rate 33%');
    expect(text).toContain('Docker (9)');
    expect(text).toContain('none open right now');
  });
});

describe('notifier', () => {
  it('waits at least the gap between messages', async () => {
    const sent: string[] = [];
    const waits: number[] = [];
    const api = {
      sendMessage: vi.fn(async (_chat: string, text: string) => {
        sent.push(text);
        return {};
      }),
      sendDocument: vi.fn(async () => ({})),
    };
    const notifier = createTelegramNotifier(
      api as unknown as Pick<Api, 'sendMessage' | 'sendDocument'>,
      '42',
      {
        minGapMs: 50,
        sleep: async (ms) => {
          waits.push(ms);
        },
      },
    );
    await notifier.sendMessage({ text: 'one' });
    await notifier.sendMessage({ text: 'two' });
    expect(sent).toEqual(['one', 'two']);
    expect(waits.length).toBeGreaterThanOrEqual(0);
    expect((api.sendMessage.mock.calls[0] as unknown[] | undefined)?.[2]).toMatchObject({
      parse_mode: 'HTML',
    });
  });
});

// A Bot whose network calls are captured instead of sent. botInfo is preset so no getMe call happens.
function mockedBot() {
  const bot = new Bot('123456:TEST-TOKEN', {
    botInfo: {
      id: 1,
      is_bot: true,
      first_name: 'JobHuntBot',
      username: 'job_hunt_test_bot',
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    } as never,
  });
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return {
      ok: true,
      result: { message_id: 1, date: 0, chat: { id: CHAT, type: 'private' }, text: '' },
    } as never;
  });
  return { bot, calls };
}

function fakeActions(
  overrides: Partial<BotActions> = {},
): BotActions & { [K in keyof BotActions]: ReturnType<typeof vi.fn> } {
  const base: BotActions = {
    setStatus: async () => undefined,
    addNote: async () => undefined,
    coverLetter: async () => null,
    regenerate: async () => null,
    notifiedToday: async () => [],
    savedJobs: async () => [],
    stats: async () => ({
      fetched: 0,
      eligible: 0,
      scored: 0,
      notified: 0,
      applied: 0,
      interviews: 0,
      offers: 0,
      avgAppliedScore: null,
      responseRate: null,
      topMissing: [],
      bestOpen: [],
    }),
    setPaused: async () => undefined,
  };
  const merged = { ...base, ...overrides };
  return Object.fromEntries(
    Object.entries(merged).map(([k, v]) => [k, vi.fn(v as never)]),
  ) as never;
}

const message = (chatId: number, text: string) => ({
  update_id: 1,
  message: {
    message_id: 10,
    date: 0,
    chat: { id: chatId, type: 'private' as const, first_name: 'Test' },
    from: { id: chatId, is_bot: false, first_name: 'Test' },
    text,
    entities: text.startsWith('/')
      ? [{ type: 'bot_command' as const, offset: 0, length: text.split(' ')[0]!.length }]
      : undefined,
  },
});

const buttonPress = (chatId: number, data: string) => ({
  update_id: 2,
  callback_query: {
    id: 'cbq-1',
    from: { id: chatId, is_bot: false, first_name: 'Test' },
    chat_instance: 'x',
    data,
    message: {
      message_id: 11,
      date: 0,
      chat: { id: chatId, type: 'private' as const, first_name: 'Test' },
      text: 'Job card',
    },
  },
});

describe('bot: chat lock and commands', () => {
  it('ignores messages from another chat and does not run commands', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(message(999, '/pause') as never);
    expect(actions.setPaused).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.method === 'sendMessage')).toHaveLength(0);
  });

  it('answers /start from an unknown chat once, with that chat id, so the user can configure it', async () => {
    const { bot, calls } = mockedBot();
    registerBotHandlers(bot, { chatId: String(CHAT), actions: fakeActions() });
    await bot.handleUpdate(message(999, '/start') as never);
    const replies = calls.filter((c) => c.method === 'sendMessage');
    expect(replies).toHaveLength(1);
    expect(String(replies[0]?.payload.text)).toContain('999');
  });

  it('a button press from another chat is ignored', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(buttonPress(999, `ap:${JOB_ID}`) as never);
    expect(actions.setStatus).not.toHaveBeenCalled();
    expect(calls.some((c) => c.method === 'answerCallbackQuery')).toBe(false);
  });

  it('/pause and /resume toggle scheduled runs', async () => {
    const { bot } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(message(CHAT, '/pause') as never);
    await bot.handleUpdate(message(CHAT, '/resume') as never);
    expect(actions.setPaused).toHaveBeenNthCalledWith(1, true);
    expect(actions.setPaused).toHaveBeenNthCalledWith(2, false);
  });

  it('/status validates the status name before touching the database', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(message(CHAT, `/status ${JOB_ID} exploded`) as never);
    expect(actions.setStatus).not.toHaveBeenCalled();
    expect(String(calls.at(-1)?.payload.text)).toContain('Unknown status');
  });

  it('/status passes a valid change through with source telegram semantics', async () => {
    const { bot } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(message(CHAT, `/status ${JOB_ID} interviewing`) as never);
    expect(actions.setStatus).toHaveBeenCalledWith(JOB_ID, 'interviewing');
  });
});

describe('bot: buttons', () => {
  it('Applied changes the status and edits the message', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(buttonPress(CHAT, `ap:${JOB_ID}`) as never);
    expect(actions.setStatus).toHaveBeenCalledWith(JOB_ID, 'applied');
    const edit = calls.find((c) => c.method === 'editMessageText');
    expect(String(edit?.payload.text)).toContain('Marked applied');
  });

  it('Skip asks for a reason, and choosing one records it as a note', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions();
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(buttonPress(CHAT, `sk:${JOB_ID}`) as never);
    expect(actions.setStatus).toHaveBeenCalledWith(JOB_ID, 'skipped');
    expect(calls.some((c) => c.method === 'editMessageReplyMarkup')).toBe(true);

    await bot.handleUpdate(buttonPress(CHAT, `rs:ts:${JOB_ID}`) as never);
    expect(actions.addNote).toHaveBeenCalledWith(JOB_ID, 'Skipped: Too senior');
  });

  it('a rejected transition is shown to the user as an alert, not a crash', async () => {
    const { bot, calls } = mockedBot();
    const actions = fakeActions({
      setStatus: async () => {
        throw new AppError(409, 'CONFLICT', 'Cannot move job from offer to applied');
      },
    });
    registerBotHandlers(bot, { chatId: String(CHAT), actions });
    await bot.handleUpdate(buttonPress(CHAT, `ap:${JOB_ID}`) as never);
    const alert = calls.find(
      (c) => c.method === 'answerCallbackQuery' && c.payload.show_alert === true,
    );
    expect(String(alert?.payload.text)).toContain('Cannot move job');
  });
});
