import { describe, expect, it } from 'vitest';
import { formatDuration, relativeTime } from './time';

const now = new Date('2026-12-08T12:00:00.000Z');

describe('relativeTime', () => {
  it('formats recent and older timestamps', () => {
    expect(relativeTime('2026-12-08T11:59:50.000Z', now)).toBe('just now');
    expect(relativeTime('2026-12-08T11:30:00.000Z', now)).toBe('30m ago');
    expect(relativeTime('2026-12-08T10:00:00.000Z', now)).toBe('2h ago');
    expect(relativeTime('2026-12-05T12:00:00.000Z', now)).toBe('3d ago');
    expect(relativeTime('2026-09-08T12:00:00.000Z', now)).toBe('3mo ago');
  });
  it('handles missing, invalid and future values', () => {
    expect(relativeTime(null, now)).toBe('—');
    expect(relativeTime('nope', now)).toBe('—');
    expect(relativeTime('2026-12-09T12:00:00.000Z', now)).toBe('just now');
  });
  it('formats durations', () => {
    expect(formatDuration('2026-12-08T11:59:30.000Z', '2026-12-08T12:00:00.000Z')).toBe('30s');
    expect(formatDuration('2026-12-08T11:55:00.000Z', null, now)).toBe('5m 0s');
  });
});
