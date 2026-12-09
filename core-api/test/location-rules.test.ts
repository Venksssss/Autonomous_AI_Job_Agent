import { describe, expect, it } from 'vitest';
import { evaluateJob } from '../src/services/filter';
import { settings } from './helpers';

const now = new Date('2026-12-08T06:00:00.000Z');
const base = {
  title: 'Junior Full Stack Developer',
  description: 'Build features with React and Node.js. 0-1 years of experience.',
  location: 'Worldwide',
  isRemote: true,
  postedAt: new Date(now.getTime() - 86_400_000),
};
const s = settings();

describe('remote roles restricted to another region (free feeds)', () => {
  it.each([
    'US Only',
    'Remote Germany',
    'Australia - Remote, Quebec, QC, Canada',
    'Europe only',
    'UK only',
  ])('rejects a remote role limited to "%s"', (location) => {
    const verdict = evaluateJob({ ...base, location }, s, now);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.reason).toContain('restricted');
  });

  it.each(['Worldwide', 'Anywhere', 'Asia', 'India', 'Remote job', 'Homeoffice', ''])(
    'keeps a remote role open to India ("%s")',
    (location) => {
      expect(evaluateJob({ ...base, location }, s, now).ok).toBe(true);
    },
  );

  it('does not treat "Business" as a US restriction', () => {
    expect(evaluateJob({ ...base, location: 'Business district, Remote' }, s, now).ok).toBe(true);
  });
});
