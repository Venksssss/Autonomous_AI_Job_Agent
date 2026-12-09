import { createHash } from 'node:crypto';

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

// Lowercases, removes punctuation, collapses spaces and drops filler words.
export function normaliseTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word && !['urgent', 'hiring', '2026'].includes(word))
    .join(' ');
}

// City is the first comma-separated part of the location, or "remote".
export function fingerprintCity(location: string | null, isRemote: boolean): string {
  if (isRemote || !location) return 'remote';
  const city = location.split(',')[0]?.trim().toLowerCase();
  return city || 'remote';
}

export function fingerprint(input: {
  company: string;
  title: string;
  location: string | null;
  isRemote: boolean;
}): string {
  const key = [
    input.company.trim().toLowerCase(),
    normaliseTitle(input.title),
    fingerprintCity(input.location, input.isRemote),
  ].join('|');
  return sha256(key);
}
