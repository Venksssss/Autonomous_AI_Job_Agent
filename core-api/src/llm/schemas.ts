import { z } from 'zod';

// Zod schemas from SPEC "AI prompts and output schemas".
// Models do not count characters reliably, so answers that are only too long are trimmed to the
// limit instead of rejected (a rejected answer twice parks the job for good).
const clampedText = (max: number) => z.string().transform((s) => s.trim().slice(0, max));
const clampedList = (max: number) =>
  z.array(z.string()).transform((items) => items.filter((s) => s.trim()).slice(0, max));

export const JobMatchSchema = z.object({
  score: z
    .number()
    .finite()
    .transform((n) => Math.min(100, Math.max(0, Math.round(n)))),
  matchedSkills: clampedList(20),
  missingSkills: clampedList(20),
  experienceFit: z.enum(['good', 'stretch', 'too_senior']),
  requirementsSummary: clampedText(600),
  summary: clampedText(400),
  redFlags: clampedList(5),
});
export type JobMatch = z.infer<typeof JobMatchSchema>;

export const MaterialsSchema = z.object({
  coverLetter: z
    .array(
      z.object({
        paragraph: z.string(),
        chunkIds: z.array(z.string().uuid()).min(1),
      }),
    )
    .min(3)
    .transform((paragraphs) => paragraphs.slice(0, 5)),
  bullets: z
    .array(
      z.object({
        text: clampedText(220),
        chunkIds: z.array(z.string().uuid()).min(1),
      }),
    )
    .min(3)
    .transform((bullets) => bullets.slice(0, 3)),
});
export type Materials = z.infer<typeof MaterialsSchema>;

export const GroundingSchema = z.object({
  unsupportedClaims: z.array(z.object({ sentence: z.string(), reason: z.string() })),
});
export type Grounding = z.infer<typeof GroundingSchema>;

// Models often wrap JSON in code fences. Accept that, reject anything else that does not parse.
export function parseJsonLoose(raw: string): unknown {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  return JSON.parse(trimmed) as unknown;
}
