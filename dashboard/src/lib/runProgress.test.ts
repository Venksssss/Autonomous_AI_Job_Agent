import { describe, expect, it } from 'vitest';
import type { Run } from './api';
import { deriveRunProgress } from './runProgress';

const run = (counts: Record<string, unknown>, finishedAt: string | null = null): Run => ({
  id: 'r1',
  workflow: 'daily_pipeline',
  startedAt: '2026-12-08T06:00:00.000Z',
  finishedAt,
  counts,
  errors: [],
});

describe('deriveRunProgress', () => {
  it('shows an empty pending stepper with no run', () => {
    const p = deriveRunProgress(undefined);
    expect(p.steps.every((s) => s.state === 'pending')).toBe(true);
    expect(p.percent).toBeNull();
  });

  it('tracks live scoring against the run budget', () => {
    const p = deriveRunProgress(
      run({
        filter: { evaluated: 40, eligible: 30, filteredOut: 10 },
        budget: 20,
        scored: 10,
        batches: 2,
      }),
    );
    const state = Object.fromEntries(p.steps.map((s) => [s.key, s.state]));
    expect(state).toMatchObject({
      collect: 'done',
      filter: 'done',
      score: 'active',
      letters: 'pending',
    });
    expect(p.scored).toBe(10);
    expect(p.total).toBe(20);
    expect(p.percent).toBe(50);
    expect(p.batches).toBe(2);
  });

  it('marks a finished run complete and unreached steps skipped', () => {
    const p = deriveRunProgress(
      run(
        { filter: { eligible: 5 }, budget: 20, scored: 5, generated: 2, digest_sent: 1 },
        '2026-12-08T06:10:00.000Z',
      ),
    );
    expect(p.running).toBe(false);
    expect(p.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    const early = deriveRunProgress(run({}, '2026-12-08T06:01:00.000Z'));
    expect(early.steps[4]?.state).toBe('skipped');
  });
});
