// Agent status pill model. Pure so it can be unit-tested.
import type { Health } from './api';

export type AgentState = 'idle' | 'running' | 'paused' | 'error';
export interface AgentStatus {
  state: AgentState;
  label: string;
}

export function workflowLabel(name: string): string {
  return name.replace(/_/g, ' ');
}

export function deriveAgentStatus(
  health: Health | undefined,
  paused: boolean | undefined,
  healthFailed: boolean,
): AgentStatus {
  if (healthFailed || (health && health.status !== 'ok'))
    return { state: 'error', label: 'Offline' };
  if (health?.running)
    return { state: 'running', label: `Running ${workflowLabel(health.running)}` };
  if (paused) return { state: 'paused', label: 'Paused' };
  if (!health) return { state: 'idle', label: 'Connecting' };
  return { state: 'idle', label: 'Idle' };
}
