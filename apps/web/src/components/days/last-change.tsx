import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isolate } from '../../lib/isolate.ts';
import { MOD } from '../../lib/shortcuts.ts';
import { Button } from '../ui/button.tsx';
import { useDayFormat } from '../../lib/day-format.ts';
import { lastChange, NO_CHANGE, useLastChange } from './change-days.ts';
import type { Moved } from './item-source.tsx';
import { useUndoKey } from './undo-key.ts';

/**
 * What the last change did, in every project it touched, with one way back.
 *
 * It only stands on pages that have no tabs beside them. Next to an open item, a tick that was undone
 * here could come back from a view that has not started again since.
 */
export function LastChange() {
  const isAny = lastChange((last) => last !== NO_CHANGE);
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-4"
    >
      {isAny ? <Change /> : null}
    </div>
  );
}

function Change() {
  const last = useLastChange();
  return last ? <ChangeBar {...last} /> : null;
}

function useMovedText(): (moved: Moved) => string {
  const { t } = useLingui();
  const format = useDayFormat();
  return ({ more, later, ...moved }) => {
    const name = isolate(moved.name);
    const day = format.longDay(moved.day);
    const where =
      more > 0
        ? t({
            message: plural(more, {
              one: `“${name}” and # other thing are now on ${day}.`,
              other: `“${name}” and # other things are now on ${day}.`,
            }),
            comment: 'Several things to do were moved to a day; {name} is the first one',
          })
        : t({
            message: `“${name}” is now on ${day}.`,
            comment: 'Something to do was moved to a day',
          });
    return later
      ? `${where} ${t({
          message: 'The steps after it moved too.',
          comment: 'Follows “X is now on Friday, January 1.”: later work on the same topic',
        })}`
      : where;
  };
}

function ChangeBar({
  freeDays,
  item,
  nowIn,
  out,
  undo,
  dismiss,
}: NonNullable<ReturnType<typeof useLastChange>>) {
  const { t } = useLingui();
  const format = useDayFormat();
  const movedText = useMovedText();
  useUndoKey(undo);
  const texts = new Set<string>();
  if (item?.action.kind === 'ticked') {
    const { isDone } = item.action;
    const name = isolate(item.action.name);
    texts.add(
      isDone
        ? t({ message: `“${ph({ name })}” is done.`, comment: '{name} is something to do' })
        : t({
            message: `“${ph({ name })}” is no longer done.`,
            comment: '{name} is something to do',
          }),
    );
  } else if (item) {
    texts.add(movedText(item.action));
  }
  for (const each of freeDays?.days ?? []) {
    const day = format.longDay(each);
    texts.add(
      freeDays!.isFree
        ? t`${ph({ day })} is kept free.`
        : t`${ph({ day })} is no longer kept free.`,
    );
  }
  return (
    <div className="fairuz-message pointer-events-auto gap-0.5">
      <div className="me-2 max-w-md py-1">
        <p>
          {[...texts].join(' ')}
          {nowIn.length > 0 ? (
            <>
              {' '}
              <Trans comment="{topics} is a list of topic names">
                Fits again: {ph({ topics: format.names(nowIn) })}.
              </Trans>
            </>
          ) : null}
        </p>
        {out.map(({ name, nowOut }) => (
          <p key={name} className="font-medium">
            {t({
              message: `No longer fits in ${ph({ project: format.names([name]) })}: ${ph({ topics: format.names(nowOut) })}.`,
              comment:
                '{project} is a project or something in it, and {topics} what has no day there any more',
            })}
          </p>
        ))}
      </div>
      <Button
        title={t({
          message: `Undo (${ph({ shortcut: `${MOD}Z` })})`,
          comment: '{shortcut} is a key, e.g. Ctrl+Z',
        })}
        aria-keyshortcuts="Control+Z Meta+Z"
        onClick={undo}
      >
        <Trans>Undo</Trans>
      </Button>
      <Button variant="ghost" onClick={dismiss}>
        <Trans>Dismiss</Trans>
      </Button>
    </div>
  );
}
