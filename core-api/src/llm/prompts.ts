import fs from 'node:fs';
import path from 'node:path';

// Prompts are versioned text files in src/prompts (copied to dist/prompts at build time).
const PROMPT_DIR = path.join(__dirname, '..', 'prompts');
const cache = new Map<string, string>();

export function loadPrompt(
  name: 'score_job.v1' | 'write_materials.v1' | 'grounding_check.v1',
): string {
  const cached = cache.get(name);
  if (cached) return cached;
  const text = fs.readFileSync(path.join(PROMPT_DIR, `${name}.txt`), 'utf8');
  cache.set(name, text);
  return text;
}

// The tags the prompts use to fence off data. A value must never be able to close one early
// (for example a job posting containing "</job_description>" followed by instructions).
const DATA_TAG = /<\s*\/?\s*(resume|job_description|context|sources|sentences)\b[^>]*>/gi;

export const neutraliseTags = (value: string): string => value.replace(DATA_TAG, '[tag removed]');

// Replaces {{name}} placeholders. Unknown placeholders are left visible so mistakes are obvious.
// Every value is data, so the fencing tags are removed from it first.
export function renderPrompt(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    key in vars ? neutraliseTags(vars[key] ?? '') : match,
  );
}
