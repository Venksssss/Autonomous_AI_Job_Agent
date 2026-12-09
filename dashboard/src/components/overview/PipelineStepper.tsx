import type { Run } from '../../lib/api';
import { deriveRunProgress, type StepState } from '../../lib/runProgress';
import { relativeTime } from '../../lib/time';
import { workflowLabel } from '../../lib/agentStatus';
import { Icon } from '../Icon';
import { ProgressBar, SectionCard } from '../ui';

const DOT: Record<StepState, string> = {
  done: 'border-ok bg-ok text-white',
  active: 'border-brand bg-brand/10 text-brand animate-pulse',
  pending: 'border-line bg-surface2 text-mute',
  skipped: 'border-line bg-surface2 text-mute opacity-60',
};

export function PipelineStepper({ run, batchSize }: { run: Run | undefined; batchSize: number }) {
  const p = deriveRunProgress(run);
  return (
    <SectionCard
      title="Today's pipeline"
      action={
        run && (
          <span className="text-xs text-mute">
            {workflowLabel(run.workflow)} ·{' '}
            {p.running ? 'running' : `finished ${relativeTime(run.finishedAt)}`}
          </span>
        )
      }
    >
      {!run ? (
        <p className="py-4 text-sm text-mute">
          No run yet. Start the pipeline to see live progress here.
        </p>
      ) : (
        <>
          <ol className="flex items-start justify-between gap-1">
            {p.steps.map((s, i) => (
              <li
                key={s.key}
                className="relative flex min-w-0 flex-1 flex-col items-center text-center"
              >
                {i > 0 && (
                  <span
                    className={`absolute right-1/2 top-4 -z-0 h-0.5 w-full ${s.state === 'done' || s.state === 'active' ? 'bg-ok/60' : 'bg-line'}`}
                  />
                )}
                <span
                  className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-semibold ${DOT[s.state]}`}
                >
                  {s.state === 'done' ? <Icon name="check" size={14} /> : i + 1}
                </span>
                <span className="mt-1.5 text-xs font-medium">{s.label}</span>
                <span className="h-4 max-w-full truncate text-[11px] text-mute">{s.detail}</span>
              </li>
            ))}
          </ol>
          {p.total !== null && p.percent !== null && (
            <div className="mt-4 space-y-1.5">
              <div className="flex justify-between text-xs text-mute">
                <span>
                  Scored {p.scored} of {p.total}
                </span>
                <span>
                  {p.batches > 0 ? `batch ${p.batches} sent` : 'no batch sent yet'} · update every{' '}
                  {batchSize} jobs
                </span>
              </div>
              <ProgressBar percent={p.percent} label={`Scored ${p.scored} of ${p.total}`} />
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}
