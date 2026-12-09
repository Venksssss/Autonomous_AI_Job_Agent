import { STATUS_LABELS } from '../../lib/format';
import { countActiveFilters, toggleStatus, type JobFilters } from '../../lib/filters';
import { Icon } from '../Icon';
import { STATUS_DOT } from '../ui';

export const SOURCES = [
  'greenhouse',
  'lever',
  'ashby',
  'arbeitnow',
  'remoteok',
  'remotive',
  'adzuna',
  'jooble',
];
const STATUS_KEYS = Object.keys(STATUS_LABELS);

export function FilterBar({
  filters,
  qInput,
  onQ,
  onChange,
  onReset,
}: {
  filters: JobFilters;
  qInput: string;
  onQ: (q: string) => void;
  onChange: (patch: Partial<JobFilters>) => void;
  onReset: () => void;
}) {
  const active = countActiveFilters({ ...filters, q: qInput });
  return (
    <div className="card sticky top-14 z-20 mb-4 space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-[200px] flex-1">
          <label className="label" htmlFor="f-q">
            Search
          </label>
          <Icon name="search" size={15} className="absolute bottom-2.5 left-3 text-mute" />
          <input
            id="f-q"
            className="input pl-9"
            placeholder="Title or company"
            value={qInput}
            onChange={(e) => onQ(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="f-source">
            Source
          </label>
          <select
            id="f-source"
            className="input"
            value={filters.source}
            onChange={(e) => onChange({ source: e.target.value })}
          >
            <option value="">All sources</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-remote">
            Remote
          </label>
          <select
            id="f-remote"
            className="input"
            value={filters.remote}
            onChange={(e) => onChange({ remote: e.target.value as JobFilters['remote'] })}
          >
            <option value="">Any</option>
            <option value="true">Remote only</option>
            <option value="false">On-site only</option>
          </select>
        </div>
        <div className="w-44">
          <label className="label" htmlFor="f-score">
            Min score: {filters.minScore}
          </label>
          <input
            id="f-score"
            type="range"
            min={0}
            max={100}
            step={5}
            className="w-full accent-brand"
            value={filters.minScore}
            onChange={(e) => onChange({ minScore: Number(e.target.value) })}
          />
        </div>
        {active > 0 && (
          <button className="btn btn-ghost" onClick={onReset}>
            <Icon name="x" size={14} /> Clear ({active})
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {STATUS_KEYS.map((s) => {
          const on = filters.statuses.includes(s);
          return (
            <button
              key={s}
              aria-pressed={on}
              onClick={() => onChange({ statuses: toggleStatus(filters.statuses, s) })}
              className={`chip transition ${on ? 'border-brand bg-brand/15 text-brand' : 'border-line text-mute hover:bg-surface2'}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[s] ?? 'bg-mute'}`} />
              {STATUS_LABELS[s]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
