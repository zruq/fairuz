import { create } from 'zustand';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'fairuz.theme';

function isPreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Last applied preference, cached locally so the first paint uses the right theme before settings load. */
export function readCachedThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isPreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference !== 'system') return preference;
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  if (typeof document === 'undefined') return resolved;
  document.documentElement.dataset.theme = resolved;
  syncWindowButtons();
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this session.
  }
  return resolved;
}

/** Tells the desktop shell the header colours, so the OS window buttons blend into it. */
function syncWindowButtons(): void {
  const bridge = typeof window === 'undefined' ? undefined : window.fairuz;
  if (!bridge?.setTitleBarColors) return;
  const styles = getComputedStyle(document.documentElement);
  const color = styles.getPropertyValue('--color-stone-100').trim();
  const symbolColor = styles.getPropertyValue('--color-stone-700').trim();
  void bridge.setTitleBarColors({ color, symbolColor }).catch(() => undefined);
}

/** Re-applies a `system` preference when the OS switches between light and dark. */
export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const query = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!query) return () => {};
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
}

export const useThemeStore = create<ThemeState>((set) => {
  const preference = readCachedThemePreference();
  return {
    preference,
    resolved: resolveTheme(preference),
    setPreference: (next) => set({ preference: next, resolved: applyThemePreference(next) }),
  };
});
