import { splitSentences, wordCount } from '../lib/text';
import type {
  LlmClient,
  LlmModels,
  LlmRequest,
  LlmTask,
  ScoreInput,
  WriteInput,
  GroundInput,
} from './types';

// Deterministic stand-in for Gemini: used by tests and DEMO_MODE. It needs no keys and never
// makes network calls. Output is simple but follows the real schemas, so the same code paths run.

const SKILL_PATTERNS: [string, RegExp][] = [
  ['React', /\breact\b/i],
  ['TypeScript', /\btypescript\b/i],
  ['JavaScript', /\bjavascript\b/i],
  ['Node.js', /\bnode(\.js)?\b/i],
  ['Express', /\bexpress\b/i],
  ['PostgreSQL', /\bpostgres(ql)?\b/i],
  ['Python', /\bpython\b/i],
  ['SQL', /\bsql\b/i],
  ['Docker', /\bdocker\b/i],
  ['AWS', /\baws\b/i],
  ['Java', /\bjava\b/i],
  ['Spring Boot', /\bspring( boot)?\b/i],
  ['Kubernetes', /\bkubernetes\b/i],
  ['MongoDB', /\bmongo(db)?\b/i],
  ['Git', /\bgit\b/i],
  ['REST APIs', /\brest(ful)?\b/i],
  ['Machine learning', /\bmachine learning\b/i],
  ['Kafka', /\bkafka\b/i],
  ['Embeddings', /\bembeddings?\b/i],
  ['Jest', /\bjest\b/i],
  ['Vitest', /\bvitest\b/i],
];

const skillsIn = (text: string) =>
  SKILL_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);

// Drops markdown headings and keeps prose, so fake letters read as sentences.
const proseOf = (content: string) =>
  content
    .replace(/^#+\s.*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
const firstSentence = (content: string) => splitSentences(proseOf(content))[0] ?? proseOf(content);

// Fake embedding: one dimension per skill in SKILL_PATTERNS, set to 1 when the text mentions it,
// then normalised. Similar skill sets get high cosine similarity, which is what retrieval needs in demo mode.
export function skillVector(text: string, dim: number): number[] {
  if (dim < SKILL_PATTERNS.length)
    throw new Error(`Fake embedding needs at least ${SKILL_PATTERNS.length} dimensions`);
  const vec = new Array<number>(dim).fill(0);
  for (const [name] of SKILL_PATTERNS.filter(([, re]) => re.test(text))) {
    vec[SKILL_PATTERNS.findIndex(([n]) => n === name)] = 1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm === 0 ? vec : vec.map((v) => v / norm);
}

export interface FakeLlmOptions {
  embeddingDim?: number;
}

export class FakeLLM implements LlmClient {
  readonly models: LlmModels = {
    generate: 'fake-generate',
    grounding: 'fake-grounding',
    embedding: 'fake-embedding',
  };
  private readonly dim: number;
  private readonly queued = new Map<LlmTask, string[]>();
  readonly calls: (LlmTask | 'embed')[] = [];

  constructor(options: FakeLlmOptions = {}) {
    this.dim = options.embeddingDim ?? 768;
  }

  // Tests can force exact raw answers (for example invalid JSON) before the heuristics run.
  queue(task: LlmTask, rawAnswer: string): this {
    const list = this.queued.get(task) ?? [];
    list.push(rawAnswer);
    this.queued.set(task, list);
    return this;
  }

  async generateJson(req: LlmRequest): Promise<string> {
    this.calls.push(req.task);
    const forced = this.queued.get(req.task)?.shift();
    if (forced !== undefined) return forced;
    switch (req.task) {
      case 'score':
        return JSON.stringify(fakeScore(req.input));
      case 'write':
        return JSON.stringify(fakeWrite(req.input));
      case 'ground':
        return JSON.stringify(fakeGround(req.input));
    }
  }

  async embed(texts: string[], _kind?: 'query' | 'document'): Promise<number[][]> {
    this.calls.push('embed');
    return texts.map((t) => skillVector(t, this.dim));
  }
}

export function fakeScore(input: ScoreInput) {
  const resumeSkills = new Set(skillsIn(input.resumeText));
  const jobSkills = skillsIn(`${input.job.title} ${input.job.description}`);
  const matched = jobSkills.filter((s) => resumeSkills.has(s));
  const missing = jobSkills.filter((s) => !resumeSkills.has(s));
  const ratio = jobSkills.length === 0 ? 0.5 : matched.length / jobSkills.length;
  const score = Math.round(20 + 80 * ratio);
  const requirements = [...matched, ...missing].join(', ') || 'general software skills';
  return {
    score,
    matchedSkills: matched,
    missingSkills: missing,
    experienceFit: 'good' as const,
    requirementsSummary:
      `${input.job.title} at ${input.job.company}. Requirements: ${requirements}.`.slice(0, 600),
    summary:
      `Matches ${matched.length} of ${jobSkills.length} skills named in the posting. ${input.job.title} at ${input.job.company}.`.slice(
        0,
        400,
      ),
    redFlags: /unpaid/i.test(input.job.description) ? ['mentions unpaid work'] : [],
  };
}

export function fakeWrite(input: WriteInput) {
  const [first, second, third] = input.chunks;
  if (!first) throw new Error('fakeWrite needs at least one chunk');
  const second_ = second ?? first;
  const third_ = third ?? first;
  const role = `${input.job.title} at ${input.job.company}`;
  const sources = (c: { id: string }) => [c.id];
  return {
    coverLetter: [
      {
        paragraph: `I am applying for the ${role}. ${firstSentence(first.content)}`,
        chunkIds: sources(first),
      },
      { paragraph: firstSentence(second_.content), chunkIds: sources(second_) },
      {
        paragraph: `${firstSentence(third_.content)} I would welcome the chance to discuss how I can contribute.`,
        chunkIds: sources(third_),
      },
    ],
    bullets: [first, second_, third_].map((c) => ({
      text: firstSentence(c.content).slice(0, 220),
      chunkIds: sources(c),
    })),
  };
}

// Flags capitalised names and numbers that appear in no source. Crude, but it catches invented employers.
export function fakeGround(input: GroundInput) {
  const sourceWords = new Set(
    input.sources
      .join(' ')
      .toLowerCase()
      .match(/[a-z0-9+#.]+/g)
      ?.map((w) => w.replace(/\.$/, '')) ?? [],
  );
  const unsupportedClaims: { sentence: string; reason: string }[] = [];
  for (const sentence of input.sentences) {
    const reasons: string[] = [];
    const words = sentence
      .split(/\s+/)
      .map((w) => w.replace(/[^A-Za-z0-9+#.-]/g, ''))
      .filter(Boolean);
    words.forEach((word, index) => {
      if (index === 0) return; // sentence starts are capitalised by grammar, not by fact
      if (
        /^[A-Z][A-Za-z+#-]+$/.test(word) &&
        word.length > 1 &&
        !sourceWords.has(word.toLowerCase())
      ) {
        reasons.push(`"${word}" does not appear in the sources`);
      }
      if (/^\d+$/.test(word) && !sourceWords.has(word)) {
        reasons.push(`number "${word}" does not appear in the sources`);
      }
    });
    if (reasons.length > 0) unsupportedClaims.push({ sentence, reason: reasons.join('; ') });
  }
  return { unsupportedClaims };
}

export const letterWordCount = (paragraphs: { paragraph: string }[]) =>
  wordCount(paragraphs.map((p) => p.paragraph).join(' '));
