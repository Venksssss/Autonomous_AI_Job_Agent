import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './paths';

// Minimal .env reader (KEY=VALUE, # comments, optional quotes). Existing env vars always win.
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    // An inline comment needs whitespace before the '#', so URLs with '#' still work.
    let value =
      line
        .slice(eq + 1)
        .split(/\s#/)[0]
        ?.trim() ?? '';
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

// Looks in the current folder, its parent, then the repository root, so every entry point finds
// the repo's .env whatever folder it was started from.
export function loadDotEnv(startDir: string = process.cwd()): string | null {
  for (const dir of [startDir, path.resolve(startDir, '..'), REPO_ROOT]) {
    const file = path.join(dir, '.env');
    if (fs.existsSync(file)) {
      const values = parseDotEnv(fs.readFileSync(file, 'utf8'));
      for (const [key, value] of Object.entries(values)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      return file;
    }
  }
  return null;
}
