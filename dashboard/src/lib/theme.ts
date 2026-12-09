// Theme resolution. The same logic is inlined in index.html to avoid a flash before React loads.
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_KEY = 'jh-theme';

export function parsePreference(raw: string | null): ThemePreference {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function resolveTheme(pref: ThemePreference, osPrefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return osPrefersDark ? 'dark' : 'light';
  return pref;
}
