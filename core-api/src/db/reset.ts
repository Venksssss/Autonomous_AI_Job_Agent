import { sql } from 'drizzle-orm';
import type { Db } from './client';

export type ResetMode = 'jobs' | 'all' | 'off';

// Start-up reset. 'jobs' clears everything the pipeline produced (jobs, scores, letters, status
// history, run history) and keeps the resume, knowledge base, companies and settings.
// 'all' also clears those, so the app asks for the resume again. 'off' keeps everything.
export async function resetOnStart(db: Db, mode: ResetMode): Promise<void> {
  if (mode === 'off') return;
  await db.execute(
    sql`truncate table status_events, generated_materials, job_matches, jobs, runs restart identity cascade`,
  );
  if (mode === 'all') {
    await db.execute(
      sql`truncate table knowledge_chunks, profile, companies, settings restart identity cascade`,
    );
  }
}
