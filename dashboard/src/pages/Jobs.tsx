import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { canMoveJob, hashParams } from '../lib/format';
import {
  DEFAULT_FILTERS,
  applyStatusFilter,
  nextSort,
  sortJobs,
  toJobParams,
  type JobFilters,
  type SortKey,
  type SortState,
} from '../lib/filters';
import { useDebounced, useHash, useLocalStorage } from '../lib/hooks';
import { useJobStatus } from '../lib/useJobStatus';
import { Icon } from '../components/Icon';
import { EmptyState, ErrorBox, PageHeader, SkeletonRows } from '../components/ui';
import { FilterBar } from '../components/jobs/FilterBar';
import { JobCards, JobsTable } from '../components/jobs/JobViews';
import { ShortcutsHelp } from '../components/jobs/ShortcutsHelp';

const PAGE_SIZES = [10, 25, 50, 100];

export default function Jobs() {
  const hash = useHash();
  const hashQ = hashParams(hash).get('q') ?? '';
  const [filters, setFilters] = useState<JobFilters>(DEFAULT_FILTERS);
  const [qInput, setQInput] = useState(hashQ);
  const [view, setView] = useLocalStorage<'table' | 'cards'>('jh-jobs-view', 'table');
  const [sort, setSort] = useState<SortState>({ key: 'fetchedAt', dir: 'desc' });
  const [selected, setSelected] = useState(0);
  const move = useJobStatus();
  const q = useDebounced(qInput, 300);

  // The top bar search jumps here with ?q=...
  useEffect(() => {
    setQInput(hashQ);
  }, [hashQ]);
  useEffect(() => {
    setFilters((f) => (f.q === q ? f : { ...f, q, page: 1 }));
  }, [q]);

  const params = toJobParams(filters);
  const jobs = useQuery({
    queryKey: ['jobs', params.toString()],
    queryFn: () => api.jobs(params),
    placeholderData: (prev) => prev,
  });

  const items = useMemo(
    () => sortJobs(applyStatusFilter(jobs.data?.items ?? [], filters.statuses), sort),
    [jobs.data, filters.statuses, sort],
  );
  const total = jobs.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  const change = useCallback((patch: Partial<JobFilters>) => {
    setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? (patch.page ?? 1) : 1 }));
    setSelected(0);
  }, []);
  const reset = () => {
    setQInput('');
    setFilters(DEFAULT_FILTERS);
    if (hashQ) window.location.hash = '#/jobs';
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) ||
        t.isContentEditable
      )
        return;
      const job = items[selected];
      const act = { s: 'saved', a: 'applied', x: 'skipped' } as const;
      if (e.key === 'j') setSelected((i) => Math.min(items.length - 1, i + 1));
      else if (e.key === 'k') setSelected((i) => Math.max(0, i - 1));
      else if (e.key === 'Enter' && job && t.tagName !== 'A' && t.tagName !== 'BUTTON')
        window.location.hash = `#/jobs/${job.id}`;
      else if (job && (e.key === 's' || e.key === 'a' || e.key === 'x')) {
        const status = act[e.key];
        if (canMoveJob(job, status)) move.mutate({ id: job.id, status });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [items, selected, move]);

  const onSort = (k: SortKey) => setSort((s) => nextSort(s, k));

  return (
    <>
      <PageHeader title="Jobs" subtitle={jobs.data ? `${total} jobs match` : undefined}>
        <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label="View">
          {(['table', 'cards'] as const).map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              aria-label={`${v} view`}
              onClick={() => setView(v)}
              className={`rounded-md px-2.5 py-1 ${view === v ? 'bg-brand/10 text-brand' : 'text-mute hover:text-ink'}`}
            >
              <Icon name={v === 'table' ? 'list' : 'grid'} size={16} />
            </button>
          ))}
        </div>
        <ShortcutsHelp />
      </PageHeader>

      <FilterBar
        filters={filters}
        qInput={qInput}
        onQ={setQInput}
        onChange={change}
        onReset={reset}
      />

      {jobs.isPending && <SkeletonRows rows={8} className="h-14" />}
      {jobs.isError && <ErrorBox error={jobs.error} />}
      {jobs.data && items.length === 0 && (
        <div className="card">
          <EmptyState
            icon="filter"
            title="No jobs match these filters"
            action={
              <button className="btn" onClick={reset}>
                Clear filters
              </button>
            }
          >
            Try a lower minimum score or remove a status chip.
          </EmptyState>
        </div>
      )}
      {items.length > 0 &&
        (view === 'table' ? (
          <JobsTable
            items={items}
            selected={selected}
            onSelect={setSelected}
            sort={sort}
            onSort={onSort}
          />
        ) : (
          <JobCards items={items} selected={selected} onSelect={setSelected} />
        ))}

      {jobs.data && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-mute">
          <span>
            {total} jobs · page {filters.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2">
              Per page
              <select
                className="input w-20 py-1"
                value={filters.pageSize}
                onChange={(e) => change({ pageSize: Number(e.target.value) })}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn"
              disabled={filters.page <= 1}
              onClick={() => change({ page: filters.page - 1 })}
            >
              Previous
            </button>
            <button
              className="btn"
              disabled={filters.page >= totalPages}
              onClick={() => change({ page: filters.page + 1 })}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
