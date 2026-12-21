import { z } from 'zod';
import { UiLocaleSchema, type UiLocale, type UiLocalePreference } from './rpc.ts';

/** How the desktop hands the OS language list to the local server (comma-separated tags). */
export const SYSTEM_LANGUAGES_ENV = 'FAIRUZ_SYSTEM_LANGUAGES';

/** BCP 47-ish tags only (letters, digits, `-`, `_`). */
export const LanguageTagSchema = z.string().regex(/^[A-Za-z0-9_-]{1,35}$/);

const FALLBACK_LOCALE: UiLocale = 'en';
const MAX_SYSTEM_LANGUAGES = 16;

/** Reads the comma-separated OS language list; values that are not language tags are dropped. */
export function parseSystemLanguages(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .filter((tag) => LanguageTagSchema.safeParse(tag).success)
    .slice(0, MAX_SYSTEM_LANGUAGES);
}

/** Base language of a tag, tolerating POSIX forms like `fr_CA.UTF-8`; null if unparseable. */
function languageOf(tag: string): string | null {
  const cleaned = tag.split(/[.@]/)[0]?.replaceAll('_', '-') ?? '';
  try {
    return new Intl.Locale(cleaned).language;
  } catch {
    // `C`, empty strings and other non-BCP 47 values from Linux locale settings.
    return null;
  }
}

/**
 * First supported language in the user's list (region ignored: `fr-CA` → `fr`), else English.
 * Shared by the renderer and the server so both read `system` the same way.
 */
export function resolveUiLocale(
  preference: UiLocalePreference,
  languages: readonly string[],
): UiLocale {
  if (preference !== 'system') return preference;
  for (const tag of languages) {
    const supported = UiLocaleSchema.safeParse(languageOf(tag));
    if (supported.success) return supported.data;
  }
  return FALLBACK_LOCALE;
}
