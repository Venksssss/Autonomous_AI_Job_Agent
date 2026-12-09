import { GoogleGenAI } from '@google/genai';
import type { LlmClient, LlmModels, LlmRequest } from './types';

export interface GeminiConfig {
  apiKey: string;
  models: LlmModels; // from GEMINI_MODEL, GEMINI_GROUNDING_MODEL, GEMINI_EMBEDDING_MODEL
  embeddingDim: number; // EMBEDDING_DIM
}

// Google's official Gen AI SDK. Model names come from env; see https://ai.google.dev/gemini-api/docs/models.
export function createGeminiClient(config: GeminiConfig): LlmClient {
  const ai = new GoogleGenAI({ apiKey: config.apiKey });
  return {
    models: config.models,
    async generateJson(req: LlmRequest): Promise<string> {
      const model = req.task === 'ground' ? config.models.grounding : config.models.generate;
      const response = await ai.models.generateContent({
        model,
        contents: req.prompt,
        config: { temperature: req.temperature, responseMimeType: 'application/json' },
      });
      return response.text ?? '';
    },
    async embed(texts: string[], kind: 'query' | 'document'): Promise<number[][]> {
      const response = await ai.models.embedContent({
        model: config.models.embedding,
        contents: texts,
        config: {
          outputDimensionality: config.embeddingDim,
          taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
        },
      });
      return (response.embeddings ?? []).map((e) => e.values ?? []);
    },
  };
}
