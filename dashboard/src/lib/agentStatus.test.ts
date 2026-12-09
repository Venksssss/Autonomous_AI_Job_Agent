import { describe, expect, it } from 'vitest';
import type { Health } from './api';
import { deriveAgentStatus } from './agentStatus';

const h = (over: Partial<Health> = {}): Health => ({
  status: 'ok',
  db: 'ok',
  n8n: 'off',
  telegram: 'ok',
  scheduler: 'builtin',
  running: null,
  demo: false,
  ...over,
});

describe('deriveAgentStatus', () => {
  it('reports each state', () => {
    expect(deriveAgentStatus(h(), false, false).state).toBe('idle');
    expect(deriveAgentStatus(h({ running: 'daily_pipeline' }), false, false).label).toBe(
      'Running daily pipeline',
    );
    expect(deriveAgentStatus(h(), true, false).state).toBe('paused');
    expect(deriveAgentStatus(undefined, false, true).state).toBe('error');
    expect(deriveAgentStatus(h({ status: 'degraded' }), false, false).state).toBe('error');
  });
  it('shows running over paused', () => {
    expect(deriveAgentStatus(h({ running: 'x' }), true, false).state).toBe('running');
  });
});
