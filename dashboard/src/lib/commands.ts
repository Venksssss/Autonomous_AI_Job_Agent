// Command palette model and filtering. Pure so it can be unit-tested.
export interface Command {
  id: string;
  label: string;
  group: 'Navigate' | 'Workflows' | 'Preferences';
  keywords?: string;
  hint?: string;
}

// Score 0 = no match. Prefix > word-start > substring > in-order subsequence.
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 100;
  if (t.split(/[\s/-]+/).some((w) => w.startsWith(q))) return 80;
  if (t.includes(q)) return 60;
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 20 : 0;
}

export function filterCommands(commands: Command[], query: string): Command[] {
  if (!query.trim()) return commands;
  return commands
    .map((c, index) => ({
      c,
      index,
      s: Math.max(matchScore(c.label, query), matchScore(c.keywords ?? '', query) * 0.8),
    }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((x) => x.c);
}
