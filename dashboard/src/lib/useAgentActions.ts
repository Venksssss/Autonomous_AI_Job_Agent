import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from './api';
import { workflowLabel } from './agentStatus';
import { useToast } from '../components/Toast';

// Workflow triggers and the pause switch, shared by the Overview, the palette and the status pill.
export function useAgentActions() {
  const qc = useQueryClient();
  const toast = useToast();

  const run = useMutation({
    mutationFn: (name: string) => api.runWorkflow(name),
    onSuccess: (data, name) => {
      const wf = workflowLabel(data.workflow || name);
      if (data.started)
        toast.success(`Started ${wf} (${data.mode === 'n8n' ? 'via n8n' : 'in-process'}).`);
      else toast.error(`${wf} did not start.`);
      void qc.invalidateQueries({ queryKey: ['runs'] });
      void qc.invalidateQueries({ queryKey: ['health'] });
    },
    onError: (err) =>
      toast.error(
        err instanceof ApiError && err.code === 'ALREADY_RUNNING'
          ? err.message || 'A workflow is already running.'
          : err instanceof Error
            ? err.message
            : 'Could not start the workflow.',
      ),
  });

  const pause = useMutation({
    mutationFn: (paused: boolean) => api.saveSettings({ paused }),
    onSuccess: (s) => {
      toast.info(s.paused ? 'Agent paused. Scheduled runs are skipped.' : 'Agent resumed.');
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not change pause.'),
  });

  return { run, pause };
}
