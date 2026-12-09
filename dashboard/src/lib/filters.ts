// Jobs filter state helpers and a small debounce. Pure so they can be unit-tested.
export interface JobFilters {
  statuses: string[];
  source: string;
  minScore: number;
  remote: '' | 'true' | 'false';
  q: string;
  page: number;
  pageSize: number;
}

export const DEFAULT_FILTERS: JobFilters = {
  statuses: [],
  source: '',
  minScore: 0,
  remote: '',
  q: '',
  page: 1,
  pageSize: 25,
};

// The API takes a single status, so multiple chips are applied as one query only when exactly one
// is chosen; otherwise the table filters the fetched page client-side (see applyStatusFilter).
export function toJobParams(f: JobFilters): URLSearchParams {
  const p = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
  if (f.statuses.length === 1 && f.statuses[0]) p.set('status', f.statuses[0]);
  if (f.source) p.set('source', f.source);
  if (f.minScore > 0) p.set('minScore', String(f.minScore));
  if (f.remote) p.set('remote', f.remote);
  if (f.q.trim()) p.set('q', f.q.trim());
  return p;
}

export function applyStatusFilter<T extends { status: string }>(
  items: T[],
  statuses: string[],
): T[] {
  return statuses.length > 1 ? items.filter((i) => statuses.includes(i.status)) : items;
}

export function toggleStatus(statuses: string[], s: string): string[] {
  return statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s];
}

export function countActiveFilters(f: JobFilters): number {
  return (
    (f.statuses.length > 0 ? 1 : 0) +
    (f.source ? 1 : 0) +
    (f.minScore > 0 ? 1 : 0) +
    (f.remote ? 1 : 0) +
    (f.q.trim() ? 1 : 0)
  );
}

export type SortKey = 'score' | 'title' | 'company' | 'status' | 'fetchedAt';
export interface SortState {
  key: SortKey;
  dir: 'asc' | 'desc';
}

export function nextSort(cur: SortState, key: SortKey): SortState {
  if (cur.key !== key) return { key, dir: key === 'score' || key === 'fetchedAt' ? 'desc' : 'asc' };
  return { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
}

export function sortJobs<
  T extends {
    score: number | null;
    title: string;
    company: string;
    status: string;
    fetchedAt: string;
  },
>(items: T[], sort: SortState): T[] {
  const m = sort.dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    if (sort.key === 'score') return ((a.score ?? -1) - (b.score ?? -1)) * m;
    return String(a[sort.key]).localeCompare(String(b[sort.key])) * m;
  });
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const wrapped = (...args: A) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => {
    if (t) clearTimeout(t);
  };
  return wrapped;
}
