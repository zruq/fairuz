import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isolate } from '../../lib/isolate.ts';
import { MOD } from '../../lib/shortcuts.ts';
import { Button } from '../ui/button.tsx';
import { CalendarIcon, CheckIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';
import { useDayFormat } from '../../lib/day-format.ts';
import { lastChange, NO_CHANGE, useLastChange } from './change-days.ts';
import { DayLeaf } from './day-leaf.tsx';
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
    <div role="status" className="fairuz-message-place absolute bottom-5 z-20">
      {isAny ? <LastOne /> : null}
    </div>
  );
}

type Change = NonNullable<ReturnType<typeof useLastChange>>;

function LastOne() {
  const last = useLastChange();
  return last ? <ChangeBar {...last} /> : null;
}

/** What was changed, by its name or its day, and what is with it now. */
function useWhatChanged() {
  const { t } = useLingui();
  const format = useDayFormat();
  return ({ freeDays, item }: Pick<Change, 'freeDays' | 'item'>) => {
    if (item?.action.kind === 'ticked') {
      const { name, isDone } = item.action;
      return {
        sign: isDone ? <CheckIcon size={16} /> : <CalendarIcon size={16} />,
        name: isolate(name),
        detail: isDone
          ? t({
              message: 'Done.',
              comment: 'Under the name of something to do that was ticked off',
            })
          : t({
              message: 'No longer done.',
              comment: 'Under the name of something to do whose tick was taken away',
            }),
      };
    }
    if (item) {
      const { more, later, day, from } = item.action;
      const name = isolate(item.action.name);
      const moved = t({
        message: `Moved to ${ph({ day: format.longDay(day) })}.`,
        comment:
          'Under the name of one or more things to do, which are of any gender. {day} is such as Friday, January 1',
      });
      const stepsToo = t({
        message: 'The steps after it moved too.',
        comment: 'Follows “Moved to Friday, January 1.”: later work on the same topic',
      });
      return {
        sign: <DayLeaf key={`${from} ${day} ${name}`} day={day} was={from} />,
        name:
          more > 0
            ? t({
                message: plural(more, { one: `${name} and # more`, other: `${name} and # more` }),
                comment: 'Several things to do were moved to a day; {name} is the first one',
              })
            : name,
        detail: later ? `${moved} ${stepsToo}` : moved,
      };
    }
    const { days, isFree } = freeDays!;
    return {
      sign: days.length === 1 ? <DayLeaf day={days[0]!} /> : <CalendarIcon size={16} />,
      name: days.length === 1 ? format.longDay(days[0]!) : format.names(days.map(format.dayMonth)),
      detail: isFree
        ? t({
            message: plural(days.length, { one: 'Kept free.', other: 'Kept free.' }),
            comment: 'Under a day or several, on which nothing is planned any more',
          })
        : t({
            message: plural(days.length, {
              one: 'No longer kept free.',
              other: 'No longer kept free.',
            }),
            comment: 'Under a day or several, which can be planned with again',
          }),
    };
  };
}

function ChangeBar({ freeDays, item, nowIn, out, undo, dismiss }: Change) {
  const { t } = useLingui();
  const format = useDayFormat();
  const whatChanged = useWhatChanged();
  useUndoKey(undo);
  const { sign, name, detail } = whatChanged({ freeDays, item });
  const outcome = [
    ...out.map((of) =>
      t({
        message: `No longer fits in ${ph({ project: format.names([of.name]) })}: ${ph({ topics: format.names(of.nowOut) })}.`,
        comment:
          '{project} is a project or something in it, and {topics} what has no day there any more',
      }),
    ),
    ...(nowIn.length > 0
      ? [
          t({
            message: `Fits again: ${ph({ topics: format.names(nowIn) })}.`,
            comment: '{topics} is a list of topic names',
          }),
        ]
      : []),
  ];
  return (
    <Message
      sign={sign}
      detail={detail}
      outcome={outcome.length > 0 ? outcome.map((line) => <p key={line}>{line}</p>) : null}
      action={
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
      }
      onDismiss={dismiss}
    >
      {name}
    </Message>
  );
}
