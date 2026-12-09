import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import type { LlmClient } from '../llm/types';

export interface RetrievedChunk {
  id: string;
  sourceType: string;
  title: string;
  content: string;
  similarity: number;
}

// Top-K chunks by cosine distance over pgvector (HNSW index). SPEC FR-3.4.
export async function retrieveChunks(
  db: Db,
  llm: LlmClient,
  query: string,
  options: { topK: number; minSimilarity: number },
): Promise<RetrievedChunk[]> {
  const [vector] = await llm.embed([query], 'query');
  if (!vector) return [];
  const literal = `[${vector.join(',')}]`;
  const result = await db.execute(sql`
    SELECT id, source_type, title, content,
           1 - (embedding <=> ${literal}::vector) AS similarity
    FROM knowledge_chunks
    ORDER BY embedding <=> ${literal}::vector
    LIMIT ${options.topK}
  `);
  const rows = (result as unknown as { rows: Record<string, unknown>[] }).rows;
  return rows
    .map((row) => ({
      id: String(row.id),
      sourceType: String(row.source_type),
      title: String(row.title),
      content: String(row.content),
      similarity: Number(row.similarity),
    }))
    .filter((chunk) => chunk.similarity >= options.minSimilarity);
}
