import pino from 'pino';

// Never log secrets, full resumes or full prompts at info level. Callers pass only ids and counts.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: {
    paths: [
      'apiKey',
      'token',
      'botToken',
      '*.apiKey',
      '*.token',
      '*.resumeText',
      '*.prompt',
      'headers.x-api-token',
    ],
    censor: '[redacted]',
  },
});

// The logger is created when this module is first imported, before .env has been read, so the
// entry points call this once the configuration is loaded. Unknown level names are ignored.
export function setLogLevel(level: string): void {
  if (level in logger.levels.values) logger.level = level;
  else logger.warn({ level }, 'unknown LOG_LEVEL; keeping the current level');
}

export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(bindings);
}
