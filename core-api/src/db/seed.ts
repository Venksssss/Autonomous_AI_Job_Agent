import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Db } from './client';
import { companies } from './schema';
import { seedSettings } from '../settings/service';
import { CONFIG_DIR } from '../lib/paths';

const BoardsFileSchema = z.object({
  boards: z.array(
    z.object({
      name: z.string().min(1),
      platform: z.enum(['greenhouse', 'lever', 'ashby']),
      boardToken: z.string().regex(/^[A-Za-z0-9._-]+$/),
    }),
  ),
});

// Adds the verified company boards from config/boards.json. Existing rows are left alone.
export async function seedBoards(db: Db): Promise<number> {
  const raw = fs.readFileSync(path.join(CONFIG_DIR, 'boards.json'), 'utf8');
  const { boards } = BoardsFileSchema.parse(JSON.parse(raw));
  if (boards.length === 0) return 0;
  const inserted = await db
    .insert(companies)
    .values(boards)
    .onConflictDoNothing()
    .returning({ id: companies.id });
  return inserted.length;
}

// Seeds default settings and the starter company boards. Safe to run many times.
export async function seedDefaults(db: Db): Promise<void> {
  await seedSettings(db);
  await seedBoards(db);
}
