export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// Top-K items by cosine similarity, dropping anything below the minimum (SPEC FR-3.4).
export function rankByCosine<T extends { embedding: number[] }>(
  query: number[],
  items: T[],
  topK: number,
  minSimilarity: number,
): (T & { similarity: number })[] {
  return items
    .map((item) => ({ ...item, similarity: cosineSimilarity(query, item.embedding) }))
    .filter((item) => item.similarity >= minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}
