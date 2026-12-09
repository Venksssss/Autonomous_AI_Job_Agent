import type { AgentState } from '../lib/agentStatus';
import { useAgentStatus } from '../lib/useAgentStatus';

const DOT: Record<AgentState, string> = {
  idle: 'bg-ok',
  running: 'bg-brand animate-pulse',
  paused: 'bg-warn',
  error: 'bg-bad',
};
const PILL: Record<AgentState, string> = {
  idle: 'border-ok/30 bg-ok/10 text-ok',
  running: 'border-brand/30 bg-brand/10 text-brand',
  paused: 'border-warn/30 bg-warn/10 text-warn',
  error: 'border-bad/30 bg-bad/10 text-bad',
};

export function AgentStatusPill() {
  const { status } = useAgentStatus();
  return (
    <a
      href="#/"
      role="status"
      aria-label={`Agent status: ${status.label}`}
      className={`chip max-w-[11rem] py-1 ${PILL[status.state]}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[status.state]}`} />
      <span className="truncate capitalize">{status.label}</span>
    </a>
  );
}
