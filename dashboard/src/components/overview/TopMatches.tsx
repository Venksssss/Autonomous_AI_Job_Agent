import type { JobListItem } from '../../lib/api';
import { relativeTime } from '../../lib/time';
import { QuickActions } from '../QuickActions';
import { EmptyState, ScoreRing, SectionCard, SkeletonRows } from '../ui';

const DONE = new Set(['applied', 'skipped', 'rejected', 'interviewing', 'offer', 'filtered_out']);

export function pickTopMatches(items: JobListItem[], n = 5): JobListItem[] {
  return items
    .filter((j) => j.score !== null && !DONE.has(j.status))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, n);
}

export function TopMatches({
  items,
  loading,
}: {
  items: JobListItem[] | undefined;
  loading: boolean;
}) {
  const top = items ? pickTopMatches(items) : [];
  return (
    <SectionCard
      title="Top matches"
      action={
        <a className="text-xs text-brand hover:underline" href="#/jobs">
          View all
        </a>
      }
    >
      {loading && <SkeletonRows rows={4} className="h-14" />}
      {!loading && top.length === 0 && (
        <EmptyState icon="briefcase" title="No scored matches yet">
          Run the pipeline and the best-fitting jobs will show up here.
        </EmptyState>
      )}
      <ul className="divide-y divide-line">
        {top.map((j) => (
          <li key={j.id} className="flex items-center gap-3 py-2.5">
            <ScoreRing score={j.score} size={40} />
            <div className="min-w-0 flex-1">
              <a
                href={`#/jobs/${j.id}`}
                className="block truncate text-sm font-medium hover:text-brand"
              >
                {j.title}
              </a>
              <p className="truncate text-xs text-mute">
                {j.company} · {relativeTime(j.fetchedAt)}
              </p>
            </div>
            <QuickActions job={j} />
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
