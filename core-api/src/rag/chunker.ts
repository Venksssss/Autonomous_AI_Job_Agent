// Splits Markdown into chunks for retrieval (SPEC FR-3.2): about 300-500 tokens with ~50 tokens of overlap.
// Every heading starts a new chunk, so each project and achievement gets a chunk of its own.

export interface ChunkOptions {
  maxTokens: number;
  overlapTokens: number;
}

export interface Chunk {
  index: number;
  title: string;
  content: string;
}

const DEFAULTS: ChunkOptions = { maxTokens: 500, overlapTokens: 50 };
const TOKENS_PER_WORD = 1.3; // rough English estimate, avoids a tokenizer dependency

export const estimateTokens = (text: string): number =>
  Math.ceil(text.split(/\s+/).filter(Boolean).length * TOKENS_PER_WORD);

interface Section {
  title: string;
  lines: string[];
}

function toSections(markdown: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { title: 'Introduction', lines: [] };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      if (current.lines.some((l) => l.trim())) sections.push(current);
      current = { title: (heading[1] ?? '').trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.some((l) => l.trim())) sections.push(current);
  return sections;
}

export function chunkMarkdown(markdown: string, options: Partial<ChunkOptions> = {}): Chunk[] {
  const { maxTokens, overlapTokens } = { ...DEFAULTS, ...options };
  const chunks: Chunk[] = [];
  const push = (title: string, content: string) => {
    chunks.push({ index: chunks.length, title, content });
  };

  for (const section of toSections(markdown)) {
    const text = section.lines.join('\n').trim();
    if (estimateTokens(text) <= maxTokens) {
      push(section.title, text);
      continue;
    }
    // Oversized section: window the words with overlap.
    const words = text.split(/\s+/).filter(Boolean);
    const windowWords = Math.max(1, Math.floor((maxTokens * 0.8) / TOKENS_PER_WORD));
    const overlapWords = Math.max(0, Math.floor(overlapTokens / TOKENS_PER_WORD));
    const step = Math.max(1, windowWords - overlapWords);
    for (let start = 0; start < words.length; start += step) {
      const window = words.slice(start, start + windowWords);
      push(section.title, window.join(' '));
      if (start + windowWords >= words.length) break;
    }
  }
  return chunks;
}

export interface FrontMatter {
  type?: string;
  title?: string;
  body: string;
}

// Reads the small "---" block at the top of a knowledge file. Only simple key: value lines are supported.
export function parseFrontMatter(markdown: string): FrontMatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  if (!match) return { body: markdown };
  const meta: Record<string, string> = {};
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1] ?? ''] = (kv[2] ?? '').trim();
  }
  return { type: meta.type, title: meta.title, body: markdown.slice(match[0].length) };
}
