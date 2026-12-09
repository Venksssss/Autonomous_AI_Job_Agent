// Derives the "Today's pipeline" stepper from a run's counts. Pure so it can be unit-tested.
import type { Run } from './api';

export type StepState = 'done' | 'active' | 'pending' | 'skipped';
export interface Step {
  key: 'collect' | 'filter' | 'score' | 'letters' | 'digest';
  label: string;
  state: StepState;
  detail: string;
}
export interface RunProgress {
  steps: Step[];
  scored: number;
  total: number | null;
  batches: number;
  percent: number | null;
  running: boolean;
}

function num(counts: Record<string, unknown>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = counts[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

export function deriveRunProgress(run: Run | null | undefined): RunProgress {
  const counts = run?.counts ?? {};
  const running = !!run && run.finishedAt === null;
  const fetched = num(counts, 'fetched', 'collected', 'inserted', 'new');
  const filterObj =
    typeof counts.filter === 'object' && counts.filter !== null
      ? (counts.filter as Record<string, unknown>)
      : {};
  const eligible = num(filterObj, 'eligible') ?? num(counts, 'eligible', 'passed_filter');
  const evaluated = num(filterObj, 'evaluated');
  const budget = num(counts, 'budget');
  const scored = num(counts, 'scored') ?? 0;
  const attempted = num(counts, 'scoring_attempted');
  const generated = num(counts, 'generated');
  const digest = num(counts, 'digest_sent');
  const batches = num(counts, 'batches') ?? 0;
  // The run's cap (counts.budget) is the live denominator; fall back to jobs attempted.
  const total = budget ?? attempted;

  const scoreDone =
    (total !== null && scored >= total) ||
    generated !== null ||
    digest !== null ||
    (!running && !!run && scored > 0);
  const completion: Record<Step['key'], boolean> = {
    collect: fetched !== null || evaluated !== null || eligible !== null,
    filter: eligible !== null || attempted !== null || budget !== null,
    score: (total !== null || scored > 0) && scoreDone,
    letters: generated !== null,
    digest: digest !== null && digest > 0,
  };
  const detail: Record<Step['key'], string> = {
    collect:
      fetched !== null ? `${fetched} jobs` : evaluated !== null ? `${evaluated} checked` : '',
    filter: eligible !== null ? `${eligible} eligible` : '',
    score: total !== null ? `${scored}/${total}` : scored > 0 ? `${scored} scored` : '',
    letters: generated !== null ? `${generated} letters` : '',
    digest: digest !== null && digest > 0 ? 'sent' : '',
  };
  const defs: [Step['key'], string][] = [
    ['collect', 'Collect'],
    ['filter', 'Filter'],
    ['score', 'Score'],
    ['letters', 'Letters'],
    ['digest', 'Digest'],
  ];
  let activeAssigned = false;
  const steps: Step[] = defs.map(([key, label]) => {
    let state: StepState;
    if (completion[key]) state = 'done';
    else if (running && !activeAssigned) state = 'active';
    else state = run ? (running ? 'pending' : 'skipped') : 'pending';
    if (state === 'active') activeAssigned = true;
    return { key, label, state, detail: detail[key] };
  });
  const percent =
    total !== null && total > 0 ? Math.min(100, Math.round((scored / total) * 100)) : null;
  return { steps, scored, total, batches, percent, running };
}
