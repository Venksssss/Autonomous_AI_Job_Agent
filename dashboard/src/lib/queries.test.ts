import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS, invalidateJobQueries } from './queries';

describe('invalidateJobQueries', () => {
  it('marks every view of a job stale', async () => {
    const qc = new QueryClient();
    const keys = [
      QUERY_KEYS.job('j1'),
      ['jobs', 'page=1&pageSize=25'],
      QUERY_KEYS.pipelineColumn('saved'),
      QUERY_KEYS.insights,
    ];
    for (const k of keys) qc.setQueryData(k, { x: 1 });
    const untouched = ['job', 'j2'];
    qc.setQueryData(untouched, { x: 1 });

    await invalidateJobQueries(qc, 'j1');

    for (const k of keys) expect(qc.getQueryState(k)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(untouched)?.isInvalidated).toBe(false);
    qc.clear();
  });
});
