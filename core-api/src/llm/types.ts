// Every LLM call goes through this interface so Gemini can be swapped and FakeLLM used in tests and demo mode.

export interface ScoreInput {
  resumeText: string;
  job: { title: string; company: string; location: string | null; description: string };
}

export interface WriteInput {
  job: { title: string; company: string };
  requirementsSummary: string;
  resumeText: string;
  chunks: { id: string; title: string; content: string }[];
}

export interface GroundInput {
  sentences: string[];
  sources: string[];
}

export type LlmRequest =
  | { task: 'score'; temperature: number; prompt: string; input: ScoreInput }
  | { task: 'write'; temperature: number; prompt: string; input: WriteInput }
  | { task: 'ground'; temperature: number; prompt: string; input: GroundInput };

export type LlmTask = LlmRequest['task'];

export interface LlmModels {
  generate: string;
  grounding: string;
  embedding: string;
}

export interface LlmClient {
  readonly models: LlmModels;
  // Keyword-hash embeddings score lower than real ones; retrieval never asks for more than this.
  readonly maxMinSimilarity?: number;
  generateJson(req: LlmRequest): Promise<string>;
  embed(texts: string[], kind: 'query' | 'document'): Promise<number[][]>;
}
