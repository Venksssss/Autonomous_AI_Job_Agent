import { describe, expect, it } from 'vitest';
import { filterCommands, matchScore, type Command } from './commands';

const cmds: Command[] = [
  { id: 'nav:jobs', label: 'Go to Jobs', group: 'Navigate' },
  { id: 'nav:settings', label: 'Go to Settings', group: 'Navigate' },
  { id: 'run', label: 'Run pipeline now', group: 'Workflows', keywords: 'collect score' },
  { id: 'theme', label: 'Switch to dark theme', group: 'Preferences', keywords: 'appearance' },
];

describe('command palette filtering', () => {
  it('returns everything for an empty query', () => {
    expect(filterCommands(cmds, '  ')).toHaveLength(4);
  });
  it('ranks word-start matches and searches keywords', () => {
    expect(filterCommands(cmds, 'set')[0]?.id).toBe('nav:settings');
    expect(filterCommands(cmds, 'appearance').map((c) => c.id)).toEqual(['theme']);
    expect(filterCommands(cmds, 'run')[0]?.id).toBe('run');
  });
  it('supports in-order fuzzy matches and drops non-matches', () => {
    expect(matchScore('Run pipeline now', 'rpn')).toBeGreaterThan(0);
    expect(filterCommands(cmds, 'zzz')).toEqual([]);
  });
});
