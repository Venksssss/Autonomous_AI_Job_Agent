import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { deriveAgentStatus } from './agentStatus';
import { useTabVisible } from './hooks';

// Polls /health every ~5 s, but only while the tab is visible.
export function useAgentStatus() {
  const visible = useTabVisible();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: api.health,
    refetchInterval: visible ? 5000 : false,
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const status = deriveAgentStatus(health.data, settings.data?.paused, health.isError);
  return { health, settings, status };
}
