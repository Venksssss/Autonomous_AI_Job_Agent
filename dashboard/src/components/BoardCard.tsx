import type { JobListItem } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { relativeTime } from '../lib/time';
import { ScoreRing, SourceAvatar } from './ui';

export function BoardCard({
  job,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  job: JobListItem;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', job.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`cursor-grab rounded-xl border border-line bg-surface p-3 text-sm shadow-card transition hover:-translate-y-0.5 hover:shadow-pop active:cursor-grabbing ${dragging ? 'opacity-40' : ''}`}
    >
      <div className="flex items-start gap-2.5">
        <ScoreRing score={job.score} size={34} />
        <div className="min-w-0 flex-1">
          <a
            className="line-clamp-2 font-medium hover:text-brand"
            href={`#/jobs/${job.id}`}
            draggable={false}
          >
            {job.title}
          </a>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-mute">
            <SourceAvatar source={job.source} size={14} />
            <span className="truncate">{job.company}</span>
          </p>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-mute" title={formatDateTime(job.fetchedAt)}>
        {relativeTime(job.fetchedAt)}
      </p>
    </div>
  );
}
