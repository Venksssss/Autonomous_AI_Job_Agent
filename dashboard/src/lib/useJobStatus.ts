import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type JobStatus } from './api';
import { STATUS_LABELS } from './format';
import { invalidateJobQueries } from './queries';
import { useToast } from '../components/Toast';

// Status change with a toast and cache invalidation; shared by every quick-action button.
export function useJobStatus() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: JobStatus }) => api.setStatus(id, status),
    onSuccess: (_d, { id, status }) => {
      toast.success(`Moved to ${STATUS_LABELS[status] ?? status}.`);
      void invalidateJobQueries(qc, id);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not change status.'),
  });
}
