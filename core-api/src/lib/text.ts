export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// True when `term` appears as a whole word/phrase (case-insensitive). "sr." works because
// the dot is escaped and the boundary check looks at the characters around the phrase.
export function containsTerm(text: string, term: string): boolean {
  const t = term.trim();
  if (!t) return false;
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}($|[^a-z0-9])`, 'i');
  return pattern.test(text);
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Math.round(Number(value));
  }
  return null;
}
