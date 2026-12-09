import { useState } from 'react';
import type { Run } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { formatDuration, relativeTime } from '../../lib/time';
import { workflowLabel } from '../../lib/agentStatus';
import { Icon } from '../Icon';
import { EmptyState, SectionCard } from '../ui';

function errorText(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e && typeof e.message === 'string')
    return e.message;
  return JSON.stringify(e);
}

function RunItem({ run }: { run: Run }) {
  const [open, setOpen] = useState(false);
  const running = run.finishedAt === null;
  const failed = run.errors.length > 0;
  const chip = running
    ? 'border-brand/30 bg-brand/10 text-brand'
    : failed
      ? 'border-warn/30 bg-warn/10 text-warn'
      : 'border-ok/30 bg-ok/10 text-ok';
  const scored = run.counts.scored;
  return (
    <li className="relative pb-4 pl-6 last:pb-0">
      <span className="absolute left-[7px] top-2 h-full w-px bg-line" />
      <span
        className={`absolute left-0 top-1.5 h-[15px] w-[15px] rounded-full border-2 border-surface ${running ? 'animate-pulse bg-brand' : failed ? 'bg-warn' : 'bg-ok'}`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium capitalize">{workflowLabel(run.workflow)}</span>
        <span className={`chip ${chip}`}>
          {running ? 'Running' : failed ? `${run.errors.length} errors` : 'Succeeded'}
        </span>
        <span className="text-xs text-mute" title={formatDateTime(run.startedAt)}>
          {relativeTime(run.startedAt)} · {formatDuration(run.startedAt, run.finishedAt)}
          {typeof scored === 'number' ? ` · ${scored} scored` : ''}
        </span>
        {failed && (
          <button
            className="btn btn-ghost btn-sm"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Icon name="chevron" size={12} className={open ? 'rotate-90' : ''} />
            Details
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-2 space-y-1 rounded-lg bg-bad/5 p-3 font-mono text-xs text-bad">
          {run.errors.map((e, i) => (
            <li key={i} className="break-words">
              {errorText(e)}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function RunTimeline({ runs }: { runs: Run[] }) {
  return (
    <SectionCard title="Recent runs">
      {runs.length === 0 ? (
        <EmptyState icon="clock" title="No runs yet">
          Run the pipeline to start.
        </EmptyState>
      ) : (
        <ol>
          {runs.map((r) => (
            <RunItem key={r.id} run={r} />
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
