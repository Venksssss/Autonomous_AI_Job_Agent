import { describe, expect, it } from 'vitest';
import type { Settings } from './api';
import { toDraft, toPatch, validateDraft } from './settingsDraft';

const settings: Settings = {
  queries: ['software engineer intern', 'backend intern'],
  locations: ['Hyderabad'],
  excludedTitleWords: ['senior'],
  keywords: ['typescript'],
  allowedLocations: ['India', 'Remote'],
  maxJobAgeDays: 14,
  maxYearsExperience: 1,
  maxScoresPerRun: 20,
  batchSize: 5,
  digestThreshold: 60,
  generateThreshold: 70,
  digestMaxJobs: 10,
  digestTime: '09:00',
  ragTopK: 5,
  ragMinSimilarity: 0.35,
  sourceBudgets: { adzuna: 50 },
  paused: false,
};

describe('settings draft', () => {
  it('round-trips settings through the draft', () => {
    const result = toPatch(toDraft(settings));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const editable: Partial<Settings> = { ...settings };
    delete editable.sourceBudgets;
    delete editable.paused;
    expect(result.patch).toEqual(editable);
  });

  it('parses comma lists and numbers from the form', () => {
    const draft = { ...toDraft(settings), queries: ' a, ,b ', ragMinSimilarity: ' 0.5 ' };
    const result = toPatch(draft);
    expect(result.ok && result.patch.queries).toEqual(['a', 'b']);
    expect(result.ok && result.patch.ragMinSimilarity).toBe(0.5);
  });

  it('refuses to save a cleared numeric field instead of sending 0', () => {
    const result = toPatch({ ...toDraft(settings), maxScoresPerRun: '' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Jobs analysed per run');
  });

  it('refuses whitespace and non-numeric values', () => {
    const result = toPatch({ ...toDraft(settings), ragTopK: '   ', digestThreshold: 'abc' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Knowledge chunks per letter');
    expect(result.error).toContain('Digest minimum score');
  });

  it('accepts an explicit 0', () => {
    const result = toPatch({ ...toDraft(settings), maxYearsExperience: '0' });
    expect(result.ok && result.patch.maxYearsExperience).toBe(0);
  });

  it('treats a missing batchSize from the API as 5', () => {
    const { batchSize: _b, ...old } = settings;
    expect(toDraft(old).batchSize).toBe('5');
  });

  it('validates ranges inline', () => {
    expect(validateDraft(toDraft(settings))).toEqual({});
    const bad = validateDraft({
      ...toDraft(settings),
      batchSize: '30',
      maxScoresPerRun: '0',
      digestTime: '9am',
    });
    expect(Object.keys(bad).sort()).toEqual(['batchSize', 'digestTime', 'maxScoresPerRun']);
  });
});
