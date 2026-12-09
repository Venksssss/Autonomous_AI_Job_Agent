import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CONFIG_DIR } from '../lib/paths';

// User-editable behaviour. Seeded from config/defaults.json and stored in the settings table.
export const SettingsSchema = z.object({
  queries: z.array(z.string().min(2)).min(1).max(20),
  locations: z.array(z.string().min(2)).min(1),
  excludedTitleWords: z.array(z.string().min(1)),
  keywords: z.array(z.string().min(1)),
  allowedLocations: z.array(z.string().min(2)),
  maxJobAgeDays: z.number().int().min(1).max(60),
  maxYearsExperience: z.number().int().min(0).max(30),
  // Jobs analysed per run. Small on purpose: every job is a Gemini call (free tier is limited).
  maxScoresPerRun: z.number().int().min(1).max(50),
  // A Telegram update is sent after every this-many analysed jobs.
  batchSize: z.number().int().min(1).max(20),
  digestThreshold: z.number().int().min(0).max(100),
  generateThreshold: z.number().int().min(0).max(100),
  digestMaxJobs: z.number().int().min(1).max(50),
  digestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24 hour, IST)'),
  ragTopK: z.number().int().min(1).max(20),
  ragMinSimilarity: z.number().min(0).max(1),
  sourceBudgets: z.record(z.string(), z.number().int().min(0)),
  paused: z.boolean(),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingKey = keyof Settings;

export function loadDefaultSettings(): Settings {
  const raw = fs.readFileSync(path.join(CONFIG_DIR, 'defaults.json'), 'utf8');
  return SettingsSchema.parse(JSON.parse(raw));
}
