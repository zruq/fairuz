/**
 * Hands the OS language list to the renderer. Sandboxed preloads cannot call `app` APIs, so the
 * main process appends it to the renderer's `process.argv` via `webPreferences.additionalArguments`.
 * This module has no imports so the sandboxed preload bundle stays dependency-free.
 */
export const SYSTEM_LANGUAGES_ARG = '--fairuz-system-languages=';

/** BCP 47-ish tags only (letters, digits, `-`, `_`); anything else is dropped. */
const LANGUAGE_TAG = /^[A-Za-z0-9_-]{1,35}$/;
const MAX_LANGUAGES = 16;

function cleanLanguages(languages: readonly string[]): string[] {
  return languages.filter((tag) => LANGUAGE_TAG.test(tag)).slice(0, MAX_LANGUAGES);
}

export function joinSystemLanguages(languages: readonly string[]): string {
  return cleanLanguages(languages).join(',');
}

export function systemLanguagesArgument(languages: readonly string[]): string {
  return SYSTEM_LANGUAGES_ARG + joinSystemLanguages(languages);
}

export function parseSystemLanguagesArgument(argv: readonly string[]): string[] {
  const arg = argv.find((value) => value.startsWith(SYSTEM_LANGUAGES_ARG));
  if (!arg) return [];
  return cleanLanguages(arg.slice(SYSTEM_LANGUAGES_ARG.length).split(','));
}
