import type { JobDetail } from '../../lib/api';
import { STATUS_LABELS, formatDateTime } from '../../lib/format';
import { relativeTime } from '../../lib/time';
import { SectionCard } from '../ui';

export function HistoryTimeline({ history }: { history: JobDetail['history'] }) {
  return (
    <SectionCard title="Status history">
      {history.length === 0 && <p className="text-sm text-mute">No changes yet.</p>}
      <ol>
        {history.map((h) => (
          <li key={h.id} className="relative pb-4 pl-6 text-sm last:pb-0">
            <span className="absolute left-[7px] top-2 h-full w-px bg-line" />
            <span className="absolute left-0 top-1.5 h-[15px] w-[15px] rounded-full border-2 border-surface bg-brand" />
            <div>
              {h.fromStatus ? `${STATUS_LABELS[h.fromStatus] ?? h.fromStatus} → ` : ''}
              <span className="font-medium">{STATUS_LABELS[h.toStatus] ?? h.toStatus}</span>
              <span className="text-mute"> · {h.source}</span>
            </div>
            {h.note && <div className="text-mute">{h.note}</div>}
            <div className="text-xs text-mute" title={formatDateTime(h.createdAt)}>
              {relativeTime(h.createdAt)}
            </div>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}
