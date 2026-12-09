import type { JobListItem } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { SortKey, SortState } from '../../lib/filters';
import { relativeTime } from '../../lib/time';
import { Icon } from '../Icon';
import { QuickActions } from '../QuickActions';
import { ScoreRing, SourceAvatar, StatusBadge } from '../ui';

interface ViewProps {
  items: JobListItem[];
  selected: number;
  onSelect: (i: number) => void;
}

const COLS: { key: SortKey; label: string; cls?: string }[] = [
  { key: 'score', label: 'Score' },
  { key: 'title', label: 'Role' },
  { key: 'company', label: 'Company' },
  { key: 'status', label: 'Status' },
  { key: 'fetchedAt', label: 'Fetched' },
];

export function JobsTable({
  items,
  selected,
  onSelect,
  sort,
  onSort,
}: ViewProps & { sort: SortState; onSort: (k: SortKey) => void }) {
  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-surface2 text-xs uppercase tracking-wide text-mute">
          <tr>
            {COLS.map((c) => (
              <th
                key={c.key}
                className="px-4 py-2.5"
                aria-sort={
                  sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button
                  className="inline-flex items-center gap-1 uppercase hover:text-ink"
                  onClick={() => onSort(c.key)}
                >
                  {c.label}
                  {sort.key === c.key && (
                    <span aria-hidden="true">{sort.dir === 'asc' ? '↑' : '↓'}</span>
                  )}
                </button>
              </th>
            ))}
            <th className="px-4 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((j, i) => (
            <tr
              key={j.id}
              onClick={() => onSelect(i)}
              aria-selected={i === selected}
              className={`group border-t border-line transition-colors hover:bg-surface2 ${i === selected ? 'bg-brand/5 shadow-[inset_3px_0_0_rgb(var(--brand))]' : ''}`}
            >
              <td className="px-4 py-2.5">
                <ScoreRing score={j.score} size={36} />
              </td>
              <td className="max-w-[320px] px-4 py-2.5">
                <a className="block truncate font-medium hover:text-brand" href={`#/jobs/${j.id}`}>
                  {j.title}
                </a>
                <div className="truncate text-xs text-mute">
                  {j.location ?? 'Location n/a'}
                  {j.isRemote ? ' · remote' : ''}
                  {j.filterReason ? ` · ${j.filterReason}` : ''}
                </div>
              </td>
              <td className="px-4 py-2.5">
                <span className="flex items-center gap-2">
                  <SourceAvatar source={j.source} size={22} />
                  {j.company}
                </span>
              </td>
              <td className="px-4 py-2.5">
                <StatusBadge status={j.status} />
              </td>
              <td
                className="whitespace-nowrap px-4 py-2.5 text-mute"
                title={formatDateTime(j.fetchedAt)}
              >
                {relativeTime(j.fetchedAt)}
              </td>
              <td className="px-4 py-2.5">
                <div className="flex items-center justify-end gap-1 opacity-60 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <QuickActions job={j} />
                  <a
                    href={j.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-ghost btn-sm text-mute"
                    aria-label={`Open posting: ${j.title}`}
                  >
                    <Icon name="external-link" size={15} />
                  </a>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function JobCards({ items, selected, onSelect }: ViewProps) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((j, i) => (
        <li
          key={j.id}
          onClick={() => onSelect(i)}
          className={`card flex flex-col gap-3 p-4 transition hover:-translate-y-0.5 hover:shadow-pop ${i === selected ? 'ring-2 ring-brand' : ''}`}
        >
          <div className="flex items-start gap-3">
            <ScoreRing score={j.score} size={44} />
            <div className="min-w-0 flex-1">
              <a href={`#/jobs/${j.id}`} className="line-clamp-2 font-medium hover:text-brand">
                {j.title}
              </a>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-mute">
                <SourceAvatar source={j.source} size={16} />
                {j.company}
              </p>
            </div>
          </div>
          <p className="truncate text-xs text-mute">
            {j.location ?? 'Location n/a'}
            {j.isRemote ? ' · remote' : ''}
          </p>
          <div className="mt-auto flex items-center justify-between">
            <span className="flex items-center gap-2">
              <StatusBadge status={j.status} />
              <span className="text-xs text-mute" title={formatDateTime(j.fetchedAt)}>
                {relativeTime(j.fetchedAt)}
              </span>
            </span>
            <QuickActions job={j} />
          </div>
        </li>
      ))}
    </ul>
  );
}
