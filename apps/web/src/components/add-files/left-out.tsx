import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { LeftOut } from '../../lib/covers.ts';
import { useDayFormat } from '../../lib/day-format.ts';

/** Files that cannot be added, by the reason. */
export interface NotTaken extends LeftOut {
  /** Of a kind that Fairuz does not open. */
  wrongType: string[];
}

/** Which files were left out, and why. */
export function LeftOutLines({ wrongType, unreadable, isProtected }: NotTaken) {
  const { t } = useLingui();
  const format = useDayFormat();
  const line = 'line-clamp-4 wrap-anywhere';
  return (
    <>
      {wrongType.length > 0 ? (
        <p className={line}>
          {t({
            message: `These can’t be opened yet: ${ph({ names: format.names(wrongType) })}. If you can save them as PDF, add that instead.`,
            comment: 'names is a list of file names',
          })}
        </p>
      ) : null}
      {unreadable.length > 0 ? (
        <p className={line}>
          {t({
            message: `Couldn’t open ${ph({ names: format.names(unreadable) })}. It may be damaged, locked with a password, or no longer there.`,
            comment: 'names is one or more names of zips, folders or files',
          })}
        </p>
      ) : null}
      {isProtected.length > 0 ? (
        <p className={line}>
          <Trans comment="names is one or more names of e-books">
            Copy-protected, so only the store’s own app can open it:{' '}
            {ph({ names: format.names(isProtected) })}
          </Trans>
        </p>
      ) : null}
    </>
  );
}
