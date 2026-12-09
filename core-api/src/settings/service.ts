import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { settings as settingsTable } from '../db/schema';
import { AppError } from '../lib/errors';
import { loadDefaultSettings, SettingsSchema, type Settings } from './schema';

// Seeds every default setting that is not stored yet. Existing user values are kept.
export async function seedSettings(db: Db): Promise<void> {
  const defaults = loadDefaultSettings();
  const rows = Object.entries(defaults).map(([key, value]) => ({ key, value: value as unknown }));
  await db.insert(settingsTable).values(rows).onConflictDoNothing();
}

export async function getSettings(db: Db): Promise<Settings> {
  const rows = await db.select().from(settingsTable);
  const merged: Record<string, unknown> = { ...loadDefaultSettings() };
  for (const row of rows) merged[row.key] = row.value;
  const parsed = SettingsSchema.safeParse(merged);
  if (!parsed.success) {
    throw new AppError(
      500,
      'SETTINGS_INVALID',
      `Stored settings are invalid: ${parsed.error.issues[0]?.message ?? ''}`,
    );
  }
  return parsed.data;
}

export async function updateSettings(db: Db, patch: Partial<Settings>): Promise<Settings> {
  const validated = SettingsSchema.partial().parse(patch);
  const rows = Object.entries(validated).map(([key, value]) => ({
    key,
    value: value as unknown,
    updatedAt: new Date(),
  }));
  if (rows.length > 0) {
    await db
      .insert(settingsTable)
      .values(rows)
      .onConflictDoUpdate({
        target: settingsTable.key,
        set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
      });
  }
  return getSettings(db);
}

export async function isPaused(db: Db): Promise<boolean> {
  return (await getSettings(db)).paused;
}
