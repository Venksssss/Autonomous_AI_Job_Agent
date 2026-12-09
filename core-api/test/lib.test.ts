import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fingerprint, normaliseTitle } from '../src/lib/fingerprint';
import { stripHtml, escapeHtml, decodeEntities } from '../src/lib/html';
import { containsTerm, splitSentences } from '../src/lib/text';
import { parseDotEnv } from '../src/lib/dotenv';
import { loadEnv, EnvError, defaultDataRoot, demoDataDir, isSyncedFolder } from '../src/env';
import { parseCareersUrl } from '../src/sources';

describe('fingerprint (FR dedupe)', () => {
  it('drops filler words and punctuation from titles', () => {
    expect(normaliseTitle('URGENT!! Software   Engineer Intern - hiring 2026')).toBe(
      'software engineer intern',
    );
  });

  it('gives the same fingerprint for the same role on an aggregator and a company board', () => {
    const adzuna = fingerprint({
      company: 'Acme Labs',
      title: 'Software Engineer Intern',
      location: 'Hyderabad, Telangana',
      isRemote: false,
    });
    const greenhouse = fingerprint({
      company: 'ACME LABS',
      title: 'Software Engineer Intern',
      location: 'Hyderabad, India',
      isRemote: false,
    });
    expect(adzuna).toBe(greenhouse);
  });

  it('separates the same title in different cities and remote roles', () => {
    const hyd = fingerprint({
      company: 'Acme',
      title: 'SWE Intern',
      location: 'Hyderabad',
      isRemote: false,
    });
    const blr = fingerprint({
      company: 'Acme',
      title: 'SWE Intern',
      location: 'Bengaluru',
      isRemote: false,
    });
    const remote = fingerprint({
      company: 'Acme',
      title: 'SWE Intern',
      location: 'Hyderabad',
      isRemote: true,
    });
    expect(hyd).not.toBe(blr);
    expect(hyd).not.toBe(remote);
  });
});

describe('html helpers', () => {
  it('strips tags and decodes entity-escaped HTML (as Greenhouse returns it)', () => {
    const escaped =
      '&lt;p&gt;Build REST APIs &amp;amp; ship &lt;b&gt;React&lt;/b&gt;.&lt;/p&gt;&lt;p&gt;0-1 years.&lt;/p&gt;';
    const text = stripHtml(escaped);
    expect(text).toContain('Build REST APIs & ship React.');
    expect(text).not.toContain('<');
    expect(text).toContain('0-1 years.');
  });

  it('keeps list items on their own lines', () => {
    expect(stripHtml('<ul><li>TypeScript</li><li>Vitest</li></ul>')).toBe('- TypeScript\n- Vitest');
  });

  it('escapes text for Telegram HTML mode', () => {
    expect(escapeHtml('R&D <Remote>')).toBe('R&amp;D &lt;Remote&gt;');
    expect(decodeEntities('&#39;hi&#x21;')).toBe("'hi!");
  });
});

describe('text helpers', () => {
  it('matches whole words and phrases only', () => {
    expect(containsTerm('Senior Engineer', 'senior')).toBe(true);
    expect(containsTerm('Sr. Engineer', 'sr.')).toBe(true);
    expect(containsTerm('Headless CMS developer', 'head')).toBe(false);
    expect(containsTerm('Leadership role', 'lead')).toBe(false);
    expect(containsTerm('Hyderabad, Telangana, India', 'India')).toBe(true);
  });

  it('splits sentences', () => {
    expect(splitSentences('One thing. Two things! Three?')).toEqual([
      'One thing.',
      'Two things!',
      'Three?',
    ]);
  });
});

describe('env and dotenv', () => {
  it('reads KEY=VALUE lines, quotes and inline comments but keeps URL fragments', () => {
    const values = parseDotEnv(
      [
        '# comment',
        'DEMO_MODE=false # true = fixtures',
        'A="quoted"',
        'URL=postgres://u:p@h/db#frag',
        'EMPTY= # none',
      ].join('\n'),
    );
    expect(values).toEqual({
      DEMO_MODE: 'false',
      A: 'quoted',
      URL: 'postgres://u:p@h/db#frag',
      EMPTY: '',
    });
  });

  it('refuses to start without required values unless DEMO_MODE=true', () => {
    expect(() => loadEnv({})).toThrow(EnvError);
    try {
      loadEnv({});
    } catch (err) {
      expect((err as Error).message).toContain('GEMINI_API_KEY is required');
    }
  });

  it('starts in demo mode with no keys at all, in its own data folder', () => {
    const env = loadEnv({ DEMO_MODE: 'true', DATA_DIR: 'data/pglite' });
    expect(env.DEMO_MODE).toBe(true);
    expect(env.DATA_DIR).toBe(demoDataDir({}));
    expect(env.DATA_DIR).not.toBe('data/pglite');
  });

  it('keeps the database out of cloud-synced folders', () => {
    expect(isSyncedFolder('C:\\Users\\me\\OneDrive - Contoso\\Desktop\\app\\data')).toBe(true);
    expect(isSyncedFolder('C:\\Users\\me\\OneDrive\\data')).toBe(true);
    expect(isSyncedFolder('/Users/me/Dropbox/app/data')).toBe(true);
    expect(isSyncedFolder('C:\\Users\\me\\AppData\\Local\\job-hunt-agent\\data')).toBe(false);
    expect(isSyncedFolder(defaultDataRoot({}))).toBe(false);
  });

  it('uses the local app-data folder by default and needs no Telegram keys', () => {
    const env = loadEnv({
      CORE_API_TOKEN: 't',
      GEMINI_API_KEY: 'k',
      GEMINI_MODEL: 'm',
      GEMINI_GROUNDING_MODEL: 'g',
      GEMINI_EMBEDDING_MODEL: 'e',
    });
    expect(env.DATA_DIR).toBe(path.join(defaultDataRoot({}), 'data'));
    expect(env.SCHEDULER).toBe('builtin');
    expect(env.TELEGRAM_CHAT_ID).toBe('');
  });

  it('database commands need no API keys', () => {
    expect(() => loadEnv({}, { requireKeys: false })).not.toThrow();
  });

  it('refuses an EMBEDDING_DIM that does not fit the stored vectors', () => {
    expect(() => loadEnv({ DEMO_MODE: 'true', EMBEDDING_DIM: '3072' })).toThrow(/EMBEDDING_DIM/);
  });
});

describe('careers URL parsing (company boards)', () => {
  it('detects platform and board token', () => {
    expect(parseCareersUrl('https://boards.greenhouse.io/acmelabs/jobs/123')).toEqual({
      platform: 'greenhouse',
      boardToken: 'acmelabs',
    });
    expect(parseCareersUrl('https://jobs.lever.co/helixrobotics')).toEqual({
      platform: 'lever',
      boardToken: 'helixrobotics',
    });
    expect(parseCareersUrl('https://jobs.ashbyhq.com/vectorlabs')).toEqual({
      platform: 'ashby',
      boardToken: 'vectorlabs',
    });
  });

  it('rejects unsupported hosts and junk', () => {
    expect(() => parseCareersUrl('https://www.linkedin.com/company/acme')).toThrow();
    expect(() => parseCareersUrl('not a url')).toThrow();
  });
});
