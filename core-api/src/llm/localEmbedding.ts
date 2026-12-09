import { sha256 } from '../lib/fingerprint';

const STOP = new Set(
  'a an and are as at be by for from has have in is it its of on or that the this to was were will with you your we our they their i my me he she his her not but if so do does did can could should would'.split(
    ' ',
  ),
);

const tokens = (text: string): string[] =>
  (text.toLowerCase().match(/[a-z0-9+#.]{2,}/g) ?? [])
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t));

// Feature hashing: every word and word pair adds weight to one of `dim` buckets (the sign comes
// from another hash bit so collisions cancel out on average); the vector is then normalised.
// Texts that share vocabulary get a high cosine similarity. Deterministic, offline, free.
export function hashEmbedding(text: string, dim: number): number[] {
  const vec = new Array<number>(dim).fill(0);
  const words = tokens(text);
  const add = (feature: string, weight: number) => {
    const h = sha256(feature);
    const bucket = parseInt(h.slice(0, 8), 16) % dim;
    const sign = parseInt(h.slice(8, 9), 16) % 2 === 0 ? 1 : -1;
    vec[bucket] = (vec[bucket] ?? 0) + sign * weight;
  };
  words.forEach((w, i) => {
    add(w, 1);
    const next = words[i + 1];
    if (next) add(`${w} ${next}`, 0.5);
  });
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return norm === 0 ? vec : vec.map((v) => v / norm);
}
