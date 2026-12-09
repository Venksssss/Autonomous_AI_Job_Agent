import { describe, expect, it } from 'vitest';
import {
  ALLOWED_MOVES,
  PIPELINE_COLUMNS,
  STATUS_LABELS,
  canMove,
  canMoveJob,
  columnCountLabel,
  formatScore,
  groupBy,
  hashParams,
  parseHash,
  parseList,
  relativeDays,
  scoreTone,
} from './format';

describe('format helpers', () => {
  it('parses comma lists and drops empty entries', () => {
    expect(parseList(' software engineer intern, ,Hyderabad ,')).toEqual([
      'software engineer intern',
      'Hyderabad',
    ]);
    expect(parseList('')).toEqual([]);
  });

  it('buckets scores into tones', () => {
    expect(scoreTone(85)).toBe('high');
    expect(scoreTone(70)).toBe('high');
    expect(scoreTone(65)).toBe('mid');
    expect(scoreTone(10)).toBe('low');
    expect(scoreTone(null)).toBe('none');
  });

  it('shows a dash when a job has no score', () => {
    expect(formatScore(null)).toBe('—');
    expect(formatScore(72)).toBe('72');
  });

  it('describes how old a posting is', () => {
    const now = new Date('2026-12-08T06:00:00.000Z');
    expect(relativeDays('2026-12-08T01:00:00.000Z', now)).toBe('today');
    expect(relativeDays('2026-12-07T01:00:00.000Z', now)).toBe('1 day ago');
    expect(relativeDays('2026-12-01T06:00:00.000Z', now)).toBe('7 days ago');
    expect(relativeDays(null, now)).toBe('—');
  });

  it('only allows the same moves the server allows', () => {
    expect(canMove('notified', 'applied')).toBe(true);
    expect(canMove('applied', 'interviewing')).toBe(true);
    expect(canMove('applied', 'notified')).toBe(false);
    expect(canMove('offer', 'rejected')).toBe(false);
    expect(canMove('saved', 'saved')).toBe(false);
    // Moves the old client table got wrong.
    expect(canMove('saved', 'notified')).toBe(false);
    expect(canMove('skipped', 'notified')).toBe(false);
    expect(canMove('skipped', 'applied')).toBe(true);
    expect(canMove('scored', 'applied')).toBe(true);
  });

  it('mirrors the server TRANSITIONS table exactly', () => {
    expect(ALLOWED_MOVES).toEqual({
      new: ['filtered_out', 'eligible'],
      filtered_out: ['eligible'],
      eligible: ['scored', 'saved', 'skipped'],
      scored: ['notified', 'saved', 'skipped', 'applied'],
      notified: ['saved', 'skipped', 'applied'],
      saved: ['applied', 'skipped'],
      skipped: ['saved', 'applied'],
      applied: ['interviewing', 'rejected'],
      interviewing: ['offer', 'rejected'],
      offer: [],
      rejected: [],
    });
    // Every status has an entry, and every target is a known status.
    expect(Object.keys(ALLOWED_MOVES).sort()).toEqual(Object.keys(STATUS_LABELS).sort());
    for (const targets of Object.values(ALLOWED_MOVES)) {
      for (const t of targets) expect(STATUS_LABELS).toHaveProperty(t);
    }
  });

  it('has a pipeline column for scored jobs and only known statuses', () => {
    expect(PIPELINE_COLUMNS).toContain('scored');
    for (const col of PIPELINE_COLUMNS) expect(STATUS_LABELS).toHaveProperty(col);
    expect(new Set(PIPELINE_COLUMNS).size).toBe(PIPELINE_COLUMNS.length);
  });

  it('prefers the per-job allowedMoves from the API', () => {
    // The API list wins over the client table, in both directions.
    expect(canMoveJob({ status: 'saved', allowedMoves: ['applied'] }, 'skipped')).toBe(false);
    expect(canMoveJob({ status: 'saved', allowedMoves: ['applied'] }, 'applied')).toBe(true);
    expect(canMoveJob({ status: 'offer', allowedMoves: [] }, 'rejected')).toBe(false);
    // Falls back to the table when the API did not send a list.
    expect(canMoveJob({ status: 'saved' }, 'skipped')).toBe(true);
    expect(canMoveJob({ status: 'saved', allowedMoves: null }, 'notified')).toBe(false);
    // Dropping a card on its own column is never a move.
    expect(canMoveJob({ status: 'saved', allowedMoves: ['saved'] }, 'saved')).toBe(false);
  });

  it('labels columns that hold more jobs than were fetched', () => {
    expect(columnCountLabel(100, 240)).toBe('showing 100 of 240');
    expect(columnCountLabel(12, 12)).toBeNull();
    expect(columnCountLabel(0, 0)).toBeNull();
  });

  it('reads the hash route', () => {
    expect(parseHash('#/')).toEqual([]);
    expect(parseHash('#/jobs/abc-123')).toEqual(['jobs', 'abc-123']);
    expect(parseHash('#/knowledge')).toEqual(['knowledge']);
    expect(parseHash('#/jobs?q=acme')).toEqual(['jobs']);
    expect(hashParams('#/jobs?q=acme').get('q')).toBe('acme');
  });

  it('groups items by key', () => {
    const grouped = groupBy([{ s: 'a' }, { s: 'b' }, { s: 'a' }], (x) => x.s);
    expect(grouped['a']).toHaveLength(2);
    expect(grouped['b']).toHaveLength(1);
  });
});
