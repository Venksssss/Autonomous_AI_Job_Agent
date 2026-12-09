import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { EMBEDDING_DIM, knowledgeChunks, type KnowledgeChunkRow } from '../db/schema';
import { AppError, notFound } from '../lib/errors';
import { sha256 } from '../lib/fingerprint';
import { logger } from '../lib/logger';
import { KNOWLEDGE_DIR } from '../lib/paths';
import type { LlmClient } from '../llm/types';
import { chunkMarkdown, parseFrontMatter } from './chunker';

export type KnowledgeSourceType = 'resume' | 'project' | 'achievement' | 'cover_letter';
const SOURCE_TYPES: KnowledgeSourceType[] = ['resume', 'project', 'achievement', 'cover_letter'];

export interface KnowledgeDoc {
  docKey: string; // stable id: "resume", "file:projects/x.md" or "manual:<uuid>"
  sourceType: KnowledgeSourceType;
  title: string;
  markdown: string;
  kind: 'resume' | 'file' | 'manual';
}

export interface SyncResult {
  chunks: number;
  embedded: number;
  reused: number;
}

const EMBED_BATCH = 32;

// The chunk title shown in the dashboard and given to the model. A chunk before the first heading
// takes the document's title; chunks of a manual entry are prefixed with the entry's title.
function chunkTitle(doc: KnowledgeDoc, sectionTitle: string): string {
  if (sectionTitle === 'Introduction' || sectionTitle === doc.title) return doc.title;
  return doc.kind === 'manual' ? `${doc.title} - ${sectionTitle}` : sectionTitle;
}

// Chunks one document and stores them (SPEC FR-3.3):
// - a chunk whose text did not change keeps its row, id and embedding, so cover letters that cite
//   it still find their sources after a re-index;
// - only new or edited text is sent to the embeddings API;
// - the hash includes the embedding model, so switching models (or leaving demo mode) re-embeds.
export async function syncDocument(db: Db, llm: LlmClient, doc: KnowledgeDoc): Promise<SyncResult> {
  const chunks = chunkMarkdown(doc.markdown);
  const existing = await db
    .select()
    .from(knowledgeChunks)
    .where(sql`${knowledgeChunks.metadata}->>'docKey' = ${doc.docKey}`);
  const oldByHash = new Map<string, KnowledgeChunkRow[]>();
  for (const row of existing) {
    const list = oldByHash.get(row.contentHash) ?? [];
    list.push(row);
    oldByHash.set(row.contentHash, list);
  }

  const prepared = chunks.map((chunk) => {
    const title = chunkTitle(doc, chunk.title);
    const contentHash = sha256(
      `${llm.models.embedding}|${EMBEDDING_DIM}\n${doc.sourceType}\n${title}\n${chunk.content}`,
    );
    const keep = oldByHash.get(contentHash)?.shift() ?? null;
    return {
      ...chunk,
      title,
      contentHash,
      keepId: keep?.id ?? null,
      embedding: keep?.embedding ?? null,
    };
  });

  const toEmbed = prepared.filter((p) => p.embedding === null);
  for (let i = 0; i < toEmbed.length; i += EMBED_BATCH) {
    const batch = toEmbed.slice(i, i + EMBED_BATCH);
    const vectors = await llm.embed(
      batch.map((b) => `${b.title}\n${b.content}`),
      'document',
    );
    batch.forEach((b, idx) => {
      b.embedding = vectors[idx] ?? null;
    });
  }
  if (prepared.some((p) => !p.embedding)) throw new Error('Embedding provider returned no vector');

  const extra = doc.kind === 'manual' ? { fullText: doc.markdown, docTitle: doc.title } : {};
  const metadataFor = (index: number) => ({
    docKey: doc.docKey,
    index,
    kind: doc.kind,
    ...extra,
  });
  const keptIds = new Set(prepared.flatMap((p) => (p.keepId ? [p.keepId] : [])));
  const removed = existing.filter((row) => !keptIds.has(row.id)).map((row) => row.id);
  await db.transaction(async (tx) => {
    if (removed.length > 0) {
      await tx.delete(knowledgeChunks).where(inArray(knowledgeChunks.id, removed));
    }
    for (const p of prepared.filter((x) => x.keepId)) {
      // Same text: only its position (and the entry metadata) can have changed.
      await tx
        .update(knowledgeChunks)
        .set({ metadata: metadataFor(p.index), sourceType: doc.sourceType })
        .where(eq(knowledgeChunks.id, p.keepId as string));
    }
    const fresh = prepared.filter((x) => !x.keepId);
    if (fresh.length > 0) {
      await tx.insert(knowledgeChunks).values(
        fresh.map((p) => ({
          sourceType: doc.sourceType,
          title: p.title,
          content: p.content,
          embedding: p.embedding as number[],
          contentHash: p.contentHash,
          metadata: metadataFor(p.index),
        })),
      );
    }
  });
  return {
    chunks: prepared.length,
    embedded: toEmbed.length,
    reused: prepared.length - toEmbed.length,
  };
}

// Reads knowledge/*.md (and knowledge/**/*.md). The front matter sets the type and title.
export function loadKnowledgeFiles(dir: string = KNOWLEDGE_DIR): KnowledgeDoc[] {
  if (!fs.existsSync(dir)) return [];
  const docs: KnowledgeDoc[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md') && entry.name.toLowerCase() !== 'readme.md') {
        const parsed = parseFrontMatter(fs.readFileSync(full, 'utf8'));
        const type = (parsed.type ?? 'project').replace('-', '_') as KnowledgeSourceType;
        if (!SOURCE_TYPES.includes(type)) {
          logger.warn(
            { file: entry.name, type: parsed.type },
            'knowledge file skipped: unknown type',
          );
          continue;
        }
        const rel = path.relative(dir, full).split(path.sep).join('/');
        docs.push({
          docKey: `file:${rel}`,
          sourceType: type,
          title: parsed.title ?? entry.name.replace(/\.md$/, ''),
          markdown: parsed.body,
          kind: 'file',
        });
      }
    }
  };
  walk(dir);
  return docs;
}

// Re-embeds everything: resume, knowledge files and manual chunks. Removes chunks of deleted files.
export async function reindexAll(
  db: Db,
  llm: LlmClient,
  input: { resumeText: string; knowledgeDir?: string },
): Promise<{ documents: number; chunks: number; embedded: number; removed: number }> {
  const docs: KnowledgeDoc[] = [];
  if (input.resumeText.trim()) {
    docs.push({
      docKey: 'resume',
      sourceType: 'resume',
      title: 'Resume',
      markdown: input.resumeText,
      kind: 'resume',
    });
  }
  docs.push(...loadKnowledgeFiles(input.knowledgeDir));
  const manual = await db
    .select()
    .from(knowledgeChunks)
    .where(sql`${knowledgeChunks.metadata}->>'kind' = 'manual'`);
  const manualDocs = new Map<string, KnowledgeChunkRow>();
  for (const row of manual) {
    const key = String((row.metadata as { docKey?: string }).docKey ?? '');
    if (key && !manualDocs.has(key)) manualDocs.set(key, row);
  }
  for (const [docKey, row] of manualDocs) {
    const meta = row.metadata as { fullText?: string; docTitle?: string };
    const fullText = String(meta.fullText ?? row.content);
    docs.push({
      docKey,
      sourceType: row.sourceType,
      title: meta.docTitle ?? row.title,
      markdown: fullText,
      kind: 'manual',
    });
  }

  let chunks = 0;
  let embedded = 0;
  for (const doc of docs) {
    const result = await syncDocument(db, llm, doc);
    chunks += result.chunks;
    embedded += result.embedded;
  }

  const keep = new Set(docs.map((d) => d.docKey));
  const all = await db
    .select({ id: knowledgeChunks.id, metadata: knowledgeChunks.metadata })
    .from(knowledgeChunks);
  const stale = all.filter(
    (row) => !keep.has(String((row.metadata as { docKey?: string }).docKey ?? '')),
  );
  if (stale.length > 0) {
    await db.delete(knowledgeChunks).where(
      inArray(
        knowledgeChunks.id,
        stale.map((s) => s.id),
      ),
    );
  }
  return { documents: docs.length, chunks, embedded, removed: stale.length };
}

export async function listChunks(db: Db): Promise<Omit<KnowledgeChunkRow, 'embedding'>[]> {
  const rows = await db
    .select({
      id: knowledgeChunks.id,
      sourceType: knowledgeChunks.sourceType,
      title: knowledgeChunks.title,
      content: knowledgeChunks.content,
      contentHash: knowledgeChunks.contentHash,
      metadata: knowledgeChunks.metadata,
      createdAt: knowledgeChunks.createdAt,
    })
    .from(knowledgeChunks)
    .orderBy(knowledgeChunks.sourceType, desc(knowledgeChunks.createdAt));
  return rows.map((r) => ({ ...r }));
}

export async function addManualChunk(
  db: Db,
  llm: LlmClient,
  input: { sourceType: KnowledgeSourceType; title: string; markdown: string },
): Promise<SyncResult> {
  const docKey = `manual:${randomUUID()}`;
  return syncDocument(db, llm, { docKey, kind: 'manual', ...input });
}

// Deletes a manual entry: every chunk of it, so a re-index cannot bring part of it back.
// Resume and file chunks are rebuilt from their source on every re-index, so they are changed
// there (upload a new resume, or edit or delete the file in knowledge/).
export async function deleteChunk(db: Db, id: string): Promise<{ deleted: number }> {
  const [row] = await db
    .select({ id: knowledgeChunks.id, metadata: knowledgeChunks.metadata })
    .from(knowledgeChunks)
    .where(eq(knowledgeChunks.id, id));
  if (!row) throw notFound(`Knowledge chunk ${id} not found`);
  const meta = row.metadata as { kind?: string; docKey?: string };
  if (meta.kind === 'resume') {
    throw new AppError(409, 'NOT_DELETABLE', 'Resume chunks change when you upload a new resume.');
  }
  if (meta.kind === 'file') {
    throw new AppError(
      409,
      'NOT_DELETABLE',
      `This chunk comes from the file knowledge/${String(meta.docKey ?? '').replace(/^file:/, '')}. Edit or delete that file, then re-index.`,
    );
  }
  if (meta.docKey) {
    const gone = await db
      .delete(knowledgeChunks)
      .where(sql`${knowledgeChunks.metadata}->>'docKey' = ${meta.docKey}`)
      .returning({ id: knowledgeChunks.id });
    return { deleted: gone.length };
  }
  await db.delete(knowledgeChunks).where(eq(knowledgeChunks.id, id));
  return { deleted: 1 };
}
