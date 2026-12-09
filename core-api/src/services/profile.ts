import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { profile } from '../db/schema';
import { badRequest } from '../lib/errors';
import { reindexAll, syncDocument } from '../rag/knowledge';
import type { LlmClient } from '../llm/types';
import { KNOWLEDGE_DIR } from '../lib/paths';

export async function getProfile(db: Db) {
  const [row] = await db.select().from(profile).limit(1);
  return row ?? null;
}

export async function hasResume(db: Db): Promise<boolean> {
  return Boolean((await getProfile(db))?.resumeText.trim());
}

export const NO_RESUME_MESSAGE =
  'No resume yet. Upload your resume on the dashboard first (the Resume step); nothing runs until then.';

// Saves the resume text and re-chunks it into the knowledge base.
export async function saveResume(db: Db, llm: LlmClient, text: string) {
  const resumeText = text.trim();
  if (resumeText.length < 50)
    throw badRequest('The resume looks too short to use (under 50 characters)', 'RESUME_TOO_SHORT');
  const existing = await getProfile(db);
  if (existing) {
    await db
      .update(profile)
      .set({ resumeText, updatedAt: new Date() })
      .where(eq(profile.id, existing.id));
  } else {
    await db.insert(profile).values({ resumeText });
  }
  const result = await syncDocument(db, llm, {
    docKey: 'resume',
    sourceType: 'resume',
    title: 'Resume',
    markdown: resumeText,
    kind: 'resume',
  });
  return { characters: resumeText.length, ...result };
}

// Re-embeds the resume and knowledge folder (used by kb:ingest and the dashboard's Reindex button).
export async function reindexKnowledge(
  db: Db,
  llm: LlmClient,
  knowledgeDir: string = KNOWLEDGE_DIR,
) {
  const current = await getProfile(db);
  return reindexAll(db, llm, { resumeText: current?.resumeText ?? '', knowledgeDir });
}
