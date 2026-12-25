import type { Spelling } from '@fairuz/contracts';
import type { Session } from 'electron';

/** Languages whose regions spell differently, and the one to take when no region is named. */
const BY_REGION: Record<string, string> = { en: 'en-US', pt: 'pt-BR' };

/**
 * What can be chosen, of the dictionaries that the browser has. It names most of them several times,
 * such as `es`, `es-ES` and `es-MX` for the same one.
 */
export function dictionaries(available: readonly string[]): string[] {
  return available.filter((code) => {
    const [language = '', ...rest] = code.split('-');
    if (language in BY_REGION) return rest.length === 1;
    return rest.length === 0 || !available.includes(language);
  });
}

/** Those for the languages of the computer. Not every language has one. */
export function dictionariesFor(
  languages: readonly string[],
  offered: readonly string[],
): string[] {
  const found = languages.flatMap((tag) => {
    const [language = ''] = tag.split(/[-_]/);
    const codes = [tag.replace('_', '-'), language, BY_REGION[language]];
    return codes.find((code) => code !== undefined && offered.includes(code)) ?? [];
  });
  return [...new Set(found)];
}

/** A dictionary that is not there yet is downloaded by the browser, once. */
export function checkSpelling(
  session: Pick<
    Session,
    'availableSpellCheckerLanguages' | 'setSpellCheckerEnabled' | 'setSpellCheckerLanguages'
  >,
  spelling: Spelling,
  languages: readonly string[],
): void {
  const offered = dictionaries(session.availableSpellCheckerLanguages);
  // One that is saved can be gone in a later version, and the browser refuses all of them then.
  const codes =
    spelling?.filter((code) => offered.includes(code)) ?? dictionariesFor(languages, offered);
  session.setSpellCheckerEnabled(codes.length > 0);
  if (codes.length > 0) session.setSpellCheckerLanguages(codes);
}
