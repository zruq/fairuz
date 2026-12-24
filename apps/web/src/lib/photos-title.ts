import { msg, ph } from '@lingui/core/macro';
import { createFormatters } from '../i18n/format.ts';
import { i18n } from '../i18n/i18n.ts';

/** What several photos that came without a folder are called, by when the first was taken. */
export function photosTitle(taken: number): string {
  return i18n._(
    msg({
      message: `Photos, ${ph({ date: createFormatters(i18n.locale).date(taken) })}`,
      comment: 'Suggested title for several photos added together, with the day they were taken',
    }),
  );
}
