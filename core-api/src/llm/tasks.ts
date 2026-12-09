import { errorMessage } from '../lib/errors';
import {
  JobMatchSchema,
  GroundingSchema,
  MaterialsSchema,
  parseJsonLoose,
  type Grounding,
  type JobMatch,
  type Materials,
} from './schemas';
import { loadPrompt, renderPrompt } from './prompts';
import type { LlmClient, ScoreInput, WriteInput, GroundInput } from './types';

export class LlmOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmOutputError';
  }
}

// Calls the model, parses and validates the answer, and retries once with the error appended (SPEC FR-4.2).
async function generateValidated<T>(
  call: (retryNote?: string) => Promise<string>,
  parse: (raw: string) => T,
): Promise<T> {
  const first = await call();
  try {
    return parse(first);
  } catch (firstErr) {
    const note = errorMessage(firstErr).slice(0, 400);
    const second = await call(note);
    try {
      return parse(second);
    } catch (secondErr) {
      throw new LlmOutputError(
        `Model output was invalid after one retry: ${errorMessage(secondErr)}`,
      );
    }
  }
}

const withRetryNote = (prompt: string, note?: string) =>
  note
    ? `${prompt}\n\nYour previous answer was rejected: ${note}\nReturn corrected JSON only.`
    : prompt;

// Score one job against the resume (FR-4.1). Temperature 0.2.
export async function scoreJob(llm: LlmClient, input: ScoreInput): Promise<JobMatch> {
  const template = loadPrompt('score_job.v1');
  const basePrompt = renderPrompt(template, {
    resume_text: input.resumeText,
    title: input.job.title,
    company: input.job.company,
    location: input.job.location ?? 'not stated',
    description: input.job.description,
  });
  return generateValidated(
    async (note) => {
      return llm.generateJson({
        task: 'score',
        temperature: 0.2,
        prompt: withRetryNote(basePrompt, note),
        input,
      });
    },
    (raw) => JobMatchSchema.parse(parseJsonLoose(raw)),
  );
}

// Cover letter and bullets, using only the retrieved chunks (FR-5.1, FR-5.2). Temperature 0.6.
// Rejects any chunk id that was not in the retrieved set.
export async function writeMaterials(llm: LlmClient, input: WriteInput): Promise<Materials> {
  const template = loadPrompt('write_materials.v1');
  const contextChunks = input.chunks.map((c) => `[${c.id}] (${c.title}) ${c.content}`).join('\n\n');
  const basePrompt = renderPrompt(template, {
    title: input.job.title,
    company: input.job.company,
    requirements_summary: input.requirementsSummary,
    resume_text: input.resumeText,
    context_chunks: contextChunks,
  });
  const allowed = new Set(input.chunks.map((c) => c.id));
  return generateValidated(
    async (note) =>
      llm.generateJson({
        task: 'write',
        temperature: 0.6,
        prompt: withRetryNote(basePrompt, note),
        input,
      }),
    (raw) => {
      const materials = MaterialsSchema.parse(parseJsonLoose(raw));
      const used = [
        ...materials.coverLetter.flatMap((p) => p.chunkIds),
        ...materials.bullets.flatMap((b) => b.chunkIds),
      ];
      const unknown = used.filter((id) => !allowed.has(id));
      if (unknown.length > 0)
        throw new Error(`unknown chunk ids: ${unknown.slice(0, 3).join(', ')}`);
      return materials;
    },
  );
}

// Second, cheaper model call that lists claims not supported by the sources (FR-5.3). Temperature 0.2.
export async function checkGrounding(llm: LlmClient, input: GroundInput): Promise<Grounding> {
  const template = loadPrompt('grounding_check.v1');
  const basePrompt = renderPrompt(template, {
    sentences: input.sentences.map((s, i) => `${i + 1}. ${s}`).join('\n'),
    sources: input.sources.map((s, i) => `SOURCE ${i + 1}: ${s}`).join('\n\n'),
  });
  return generateValidated(
    async (note) =>
      llm.generateJson({
        task: 'ground',
        temperature: 0.2,
        prompt: withRetryNote(basePrompt, note),
        input,
      }),
    (raw) => GroundingSchema.parse(parseJsonLoose(raw)),
  );
}
