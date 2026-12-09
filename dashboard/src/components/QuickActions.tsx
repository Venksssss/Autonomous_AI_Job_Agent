import type { JobListItem, JobStatus } from '../lib/api';
import { canMoveJob } from '../lib/format';
import { useJobStatus } from '../lib/useJobStatus';
import { Icon, type IconName } from './Icon';
import { Tooltip } from './ui';

const ACTIONS: { status: JobStatus; label: string; icon: IconName; tone: string }[] = [
  { status: 'saved', label: 'Save', icon: 'bookmark', tone: 'hover:text-warn' },
  { status: 'applied', label: 'Mark applied', icon: 'check', tone: 'hover:text-ok' },
  { status: 'skipped', label: 'Skip', icon: 'x', tone: 'hover:text-bad' },
];

export function QuickActions({ job }: { job: JobListItem }) {
  const move = useJobStatus();
  return (
    <div className="flex items-center gap-0.5">
      {ACTIONS.map((a) => (
        <Tooltip key={a.status} text={a.label}>
          <button
            className={`btn btn-ghost btn-sm text-mute ${a.tone}`}
            aria-label={`${a.label}: ${job.title}`}
            disabled={!canMoveJob(job, a.status) || move.isPending}
            onClick={() => move.mutate({ id: job.id, status: a.status })}
          >
            <Icon name={a.icon} size={15} />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
