import fs from 'node:fs';
import path from 'node:path';
import { loadSourceFixture } from '../src/sources/demo-http';
import type { SourceId } from '../src/sources/types';
import { loadDefaultSettings, type Settings } from '../src/settings/schema';
import { FIXTURES_DIR } from '../src/lib/paths';

export const fixtureNow = new Date('2026-12-08T06:00:00.000Z');

// Fixture payload with its date tokens rebased to fixtureNow, so the 7-day age filter behaves the same every day.
export const fixture = (source: SourceId) => loadSourceFixture(source, fixtureNow);

export const demoResume = () => fs.readFileSync(path.join(FIXTURES_DIR, 'demo-resume.md'), 'utf8');

export const settings = (overrides: Partial<Settings> = {}): Settings => ({
  ...loadDefaultSettings(),
  ...overrides,
});
