import { describe, expect, it } from 'vitest';
import { checkApiRequestOrigin, isApiPath } from './originCheck';

const ok = (headers: Record<string, string | undefined>) => checkApiRequestOrigin(headers).ok;

describe('api origin check', () => {
  it('allows the dashboard calling its own /api', () => {
    // Same-origin GET: browsers send sec-fetch-site but usually no Origin.
    expect(ok({ host: '127.0.0.1:5173', 'sec-fetch-site': 'same-origin' })).toBe(true);
    // Same-origin POST carries an Origin that matches Host.
    expect(
      ok({
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      }),
    ).toBe(true);
    expect(ok({ host: 'localhost:5173', origin: 'http://localhost:5173' })).toBe(true);
    expect(ok({ host: '[::1]:5173', origin: 'http://[::1]:5173' })).toBe(true);
  });

  it('allows non-browser clients and direct navigation', () => {
    expect(ok({ host: '127.0.0.1:5173' })).toBe(true);
    expect(ok({ host: '127.0.0.1:5173', 'sec-fetch-site': 'none' })).toBe(true);
  });

  it('rejects cross-site requests by sec-fetch-site', () => {
    expect(ok({ host: '127.0.0.1:5173', 'sec-fetch-site': 'cross-site' })).toBe(false);
    expect(ok({ host: '127.0.0.1:5173', 'sec-fetch-site': 'same-site' })).toBe(false);
  });

  it('rejects an Origin that does not match the Host', () => {
    expect(ok({ host: '127.0.0.1:5173', origin: 'https://evil.example' })).toBe(false);
    expect(ok({ host: '127.0.0.1:5173', origin: 'http://localhost:5173' })).toBe(false);
    expect(ok({ host: '127.0.0.1:5173', origin: 'http://127.0.0.1:3000' })).toBe(false);
    expect(ok({ host: '127.0.0.1:5173', origin: 'null' })).toBe(false);
  });

  it('rejects non-loopback Host headers (DNS rebinding)', () => {
    expect(ok({ host: 'evil.example:5173', origin: 'http://evil.example:5173' })).toBe(false);
    expect(ok({})).toBe(false);
  });

  it('reports a reason when it refuses', () => {
    const result = checkApiRequestOrigin({ host: '127.0.0.1:5173', origin: 'https://x.test' });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('https://x.test') });
  });

  it('guards every path the /api proxy forwards', () => {
    expect(isApiPath('/api/jobs')).toBe(true);
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/src/main.tsx')).toBe(false);
    expect(isApiPath(undefined)).toBe(false);
  });
});
