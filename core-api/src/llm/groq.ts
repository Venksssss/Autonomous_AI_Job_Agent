import type { LlmClient, LlmModels, LlmRequest } from './types';
import { hashEmbedding } from './localEmbedding';

export interface GroqConfig {
  apiKey: string;
  models: { generate: string; grounding: string }; // GROQ_MODEL, GROQ_GROUNDING_MODEL
  embeddingDim: number; // EMBEDDING_DIM
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

// Groq's OpenAI-compatible chat endpoint, asked for a JSON object. Groq has no embeddings API, so
// embeddings are computed locally with a keyword-hashing vector (no model, no key, no network).
export function createGroqClient(config: GroqConfig): LlmClient {
  const baseUrl = (config.baseUrl ?? 'https://api.groq.com/openai/v1').replace(/\/$/, '');
  const doFetch = config.fetchImpl ?? fetch;
  const models: LlmModels = { ...config.models, embedding: 'local-keyword-hash' };
  return {
    models,
    maxMinSimilarity: 0.2,
    async generateJson(req: LlmRequest): Promise<string> {
      const model = req.task === 'ground' ? config.models.grounding : config.models.generate;
      const response = await doFetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model,
          temperature: req.temperature,
          response_format: { type: 'json_object' },
          // Short reasoning keeps answers fast and cheap on gpt-oss models; other models ignore it.
          ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
          messages: [
            { role: 'system', content: 'Reply with a single valid JSON object and nothing else.' },
            { role: 'user', content: req.prompt },
          ],
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) {
        const body = (await response.text().catch(() => '')).slice(0, 300);
        // The status is kept on the error so the rate limiter can recognise 429 and 5xx.
        throw Object.assign(new Error(`Groq ${response.status}: ${body}`), {
          status: response.status,
        });
      }
      const data = (await response.json()) as {
        choices?: { message?: { content?: string | null } }[];
      };
      return data.choices?.[0]?.message?.content ?? '';
    },
    async embed(texts: string[]): Promise<number[][]> {
      return texts.map((t) => hashEmbedding(t, config.embeddingDim));
    },
  };
}
