import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FILTERS,
  applyStatusFilter,
  countActiveFilters,
  debounce,
  nextSort,
  sortJobs,
  toJobParams,
  toggleStatus,
} from './filters';

describe('filter helpers', () => {
  it('builds API params and omits defaults', () => {
    expect(toJobParams(DEFAULT_FILTERS).toString()).toBe('page=1&pageSize=25');
    const p = toJobParams({
      ...DEFAULT_FILTERS,
      statuses: ['saved'],
      minScore: 60,
      q: ' acme ',
      remote: 'true',
    });
    expect(p.get('status')).toBe('saved');
    expect(p.get('minScore')).toBe('60');
    expect(p.get('q')).toBe('acme');
    expect(p.get('remote')).toBe('true');
  });
  it('filters client-side only for several statuses', () => {
    const items = [{ status: 'saved' }, { status: 'applied' }, { status: 'new' }];
    expect(applyStatusFilter(items, ['saved', 'applied'])).toHaveLength(2);
    expect(applyStatusFilter(items, ['saved'])).toHaveLength(3);
    expect(toJobParams({ ...DEFAULT_FILTERS, statuses: ['saved', 'applied'] }).has('status')).toBe(
      false,
    );
  });
  it('toggles statuses and counts active filters', () => {
    expect(toggleStatus(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleStatus(['a', 'b'], 'a')).toEqual(['b']);
    expect(countActiveFilters(DEFAULT_FILTERS)).toBe(0);
    expect(countActiveFilters({ ...DEFAULT_FILTERS, statuses: ['a'], minScore: 5, q: 'x' })).toBe(
      3,
    );
  });
  it('sorts with nulls last-ish and flips direction', () => {
    const rows = [
      { score: null, title: 'b', company: 'x', status: 's', fetchedAt: '1' },
      { score: 80, title: 'a', company: 'x', status: 's', fetchedAt: '2' },
    ];
    expect(sortJobs(rows, { key: 'score', dir: 'desc' })[0]?.score).toBe(80);
    expect(sortJobs(rows, { key: 'title', dir: 'asc' })[0]?.title).toBe('a');
    expect(nextSort({ key: 'score', dir: 'desc' }, 'score').dir).toBe('asc');
    expect(nextSort({ key: 'score', dir: 'desc' }, 'title')).toEqual({ key: 'title', dir: 'asc' });
  });
  it('debounces calls', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d('a');
    d('b');
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('b');
    vi.useRealTimers();
  });
});
