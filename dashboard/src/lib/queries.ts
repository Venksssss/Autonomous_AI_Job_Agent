import type { QueryClient } from '@tanstack/react-query';

// Query keys shared between pages. Prefix keys: invalidating ['pipeline-jobs'] also refreshes
// every ['pipeline-jobs', <column>] query.
export const QUERY_KEYS = {
  jobs: ['jobs'] as const,
  job: (id: string) => ['job', id] as const,
  pipelineJobs: ['pipeline-jobs'] as const,
  pipelineColumn: (status: string) => ['pipeline-jobs', status] as const,
  insights: ['insights'] as const,
};

// Call after anything that changes a job (status, note, regenerate, retry scoring) so every
// view that shows it refetches instead of waiting out the staleTime.
export function invalidateJobQueries(qc: QueryClient, id?: string): Promise<void> {
  const keys: readonly (readonly unknown[])[] = [
    QUERY_KEYS.jobs,
    QUERY_KEYS.pipelineJobs,
    QUERY_KEYS.insights,
    ...(id ? [QUERY_KEYS.job(id)] : []),
  ];
  return Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey }))).then(
    () => undefined,
  );
}
