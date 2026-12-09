// CSRF guard for the token-injecting /api proxy (used by vite.config.ts). Kept free of Node and
// React imports so vitest can test it directly.
//
// The proxy adds the API token to every request it forwards, so any website the user visits
// could otherwise fire "simple" cross-site requests at http://127.0.0.1:5173/api. Browsers mark
// those with Sec-Fetch-Site and/or Origin; we only forward requests that are same-origin.

export type HeaderBag = Record<string, string | string[] | undefined>;

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function hostnameOf(host: string): string {
  // "127.0.0.1:5173" -> "127.0.0.1", "[::1]:5173" -> "[::1]"
  const m = /^(\[[^\]]+\]|[^:]+)(?::\d+)?$/.exec(host);
  return (m?.[1] ?? host).toLowerCase();
}

export type OriginCheck = { ok: true } | { ok: false; reason: string };

export function checkApiRequestOrigin(headers: HeaderBag): OriginCheck {
  const host = first(headers['host'])?.trim().toLowerCase();
  if (!host) return { ok: false, reason: 'missing Host header' };
  // The dashboard is only served on loopback; anything else is a DNS-rebinding attempt.
  if (!LOOPBACK_HOSTNAMES.has(hostnameOf(host))) {
    return { ok: false, reason: `unexpected Host ${host}` };
  }

  const site = first(headers['sec-fetch-site'])?.trim().toLowerCase();
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    return { ok: false, reason: `cross-site request (sec-fetch-site: ${site})` };
  }

  const origin = first(headers['origin'])?.trim();
  if (origin !== undefined) {
    let originHost: string;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return { ok: false, reason: `unparseable Origin ${origin}` };
    }
    if (originHost !== host) {
      return { ok: false, reason: `Origin ${origin} does not match Host ${host}` };
    }
  }

  return { ok: true };
}

// Same prefix match the Vite proxy uses for its '/api' key, so nothing proxied skips the guard.
export function isApiPath(url: string | undefined): boolean {
  return (url ?? '').startsWith('/api');
}
