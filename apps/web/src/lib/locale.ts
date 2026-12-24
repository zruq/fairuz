import {
  UiLocalePreferenceSchema,
  resolveUiLocale,
  type UiLocale,
  type UiLocalePreference,
} from '@fairuz/contracts';
import { create } from 'zustand';
import { activateLocale } from '../i18n/i18n.ts';

const STORAGE_KEY = 'fairuz.locale';

/** Each language is named in itself so people can find theirs whatever the current UI language. */
export const LANGUAGE_ENDONYMS = {
  en: 'English',
  fr: 'Français',
  ar: 'العربية',
} satisfies Record<UiLocale, string>;

/** Last applied preference, cached locally so the first paint is in the right language. */
export function readCachedLocalePreference(): UiLocalePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const parsed = UiLocalePreferenceSchema.safeParse(window.localStorage.getItem(STORAGE_KEY));
    return parsed.success ? parsed.data : 'system';
  } catch {
    return 'system';
  }
}

/** OS languages from the desktop shell, else the browser's list; most preferred first. */
export function systemLanguages(): readonly string[] {
  if (typeof window === 'undefined') return [];
  const fromShell = window.fairuz?.systemLanguages;
  if (fromShell && fromShell.length > 0) return fromShell;
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/** The UI language for a preference (shared rule in contracts, so the server agrees). */
export function resolveLocale(
  preference: UiLocalePreference,
  languages: readonly string[] = systemLanguages(),
): UiLocale {
  return resolveUiLocale(preference, languages);
}

export function applyLocalePreference(preference: UiLocalePreference): UiLocale {
  const resolved = resolveLocale(preference);
  activateLocale(resolved);
  if (typeof window === 'undefined') return resolved;
  void window.fairuz?.setLanguage?.(resolved).catch(() => undefined);
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Storage can be unavailable (private mode); the language still applies for this session.
  }
  return resolved;
}

/** Re-applies a `system` preference when the browser's language list changes. */
export function watchSystemLocale(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('languagechange', onChange);
  return () => window.removeEventListener('languagechange', onChange);
}

interface LocaleState {
  preference: UiLocalePreference;
  resolved: UiLocale;
  setPreference: (preference: UiLocalePreference) => void;
}

export const useLocaleStore = create<LocaleState>((set) => {
  const preference = readCachedLocalePreference();
  return {
    preference,
    resolved: resolveLocale(preference),
    setPreference: (next) => set({ preference: next, resolved: applyLocalePreference(next) }),
  };
});
