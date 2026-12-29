import { Popover } from '@base-ui/react/popover';
import { Trans, useLingui } from '@lingui/react/macro';
import { addDays } from '@fairuz/contracts';
import type { ShownDayEntry, StartEntryProps } from 'fairuz/next';
import type { ComponentProps, ElementType, ReactNode } from 'react';
import { useIsSecondClick } from '../../lib/double-click.ts';
import { openTab } from '../../plugins/api/going.ts';
import { useWork } from '../guide/use-work.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, ChevronRightIcon } from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import type { ShownSource } from './day-sources.ts';
import { useDaysHere } from './days-context.ts';
import { canGoTo, roomAfter } from './days.ts';
import { MoreOfItem, StartItem, useIsPart } from './item-source.tsx';
import { ink, Name, ProjectDot, SourceName, useRoomText } from './parts.tsx';

type Side = ComponentProps<typeof Popover.Positioner>['side'];
type Anchor = ComponentProps<typeof Popover.Positioner>['anchor'];
type FinalFocus = ComponentProps<typeof Popover.Popup>['finalFocus'];

/** How far ahead "Move to" lists days. */
const MOVE_DAYS = 28;

interface OfEntry {
  source: ShownSource;
  entry: ShownDayEntry;
}

/** Opens what an entry is from. */
export const openSource = ({ id, projectId }: ShownSource): void =>
  void openTab(projectId, { kind: 'plugin_item', id });

/** To begin with it, or go on. Nothing once it is done. */
export function StartEntry({
  source,
  entry,
  ...button
}: OfEntry & Pick<StartEntryProps, 'variant' | 'className'>) {
  if (entry.isDone || entry.isDeadline) return null;
  return <StartItem sourceId={source.id} entryId={entry.id} {...button} />;
}

/** What the button does, for a name that does the same. */
export function useOpenEntry({ source, entry }: OfEntry): () => void {
  const { open, busy } = useWork();
  const isPart = useIsPart();
  const isSecondClick = useIsSecondClick();
  return () => {
    if (entry.isDone || !isPart(source.id, entry.id)) openSource(source);
    else if (!busy && !isSecondClick()) {
      open({ source: { kind: 'plugin_item', id: source.id }, partId: entry.id });
    }
  };
}

/** How long it takes. Nothing where nobody said that. */
export function EntryFacts({ entry, className = '' }: OfEntry & { className?: string }) {
  const { format } = useDaysHere();
  if (entry.isDeadline || entry.minutes === 0) return null;
  return (
    <p className={`text-xs text-stone-600 ${className}`}>
      <bdi>{format.duration(entry.minutes)}</bdi>
    </p>
  );
}

function More({ source, entry }: OfEntry) {
  return (
    <>
      {entry.about && !entry.isDone ? <About>{entry.about}</About> : null}
      <MoreOfItem sourceId={source.id} entryId={entry.id} />
    </>
  );
}

// ─── The popup ───────────────────────────────────────────────────────────────────────────────────

export function PopupBox({
  side,
  anchor,
  finalFocus,
  children,
}: {
  side: Side;
  /** What it stands by, when that is not the button that opened it. */
  anchor?: Anchor;
  finalFocus?: FinalFocus;
  children: ReactNode;
}) {
  return (
    <Popover.Portal>
      <Popover.Positioner
        side={side}
        anchor={anchor}
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="z-50 outline-none"
      >
        <Popover.Popup
          finalFocus={finalFocus}
          className="fairuz-sheet w-80 origin-(--transform-origin) transition-[scale,opacity] duration-100 data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}

/** The name of the project over its work, which opens what that is from. */
function SourceLink({ source }: { source: ShownSource }) {
  const { t } = useLingui();
  return (
    <button
      type="button"
      title={t`Open`}
      onClick={() => openSource(source)}
      className={
        '-mx-1 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1 text-xs text-quiet hover:bg-tint hover:text-tint-words'
      }
    >
      <ProjectDot />
      <SourceName source={source} />
      <ChevronRightIcon size={9} className="shrink-0 text-stone-500" />
    </button>
  );
}

/** Everything about one thing to do, and what can be done with it. */
export function EntryPopup({ side = 'inline-end', ...of }: OfEntry & { side?: Side }) {
  return (
    <PopupBox side={side}>
      <EntryDetails {...of} Title={Popover.Title} />
    </PopupBox>
  );
}

/** The same without the popup. `Title` is what names whatever it is in. */
export function EntryDetails({
  source,
  entry,
  Title = 'h2',
}: OfEntry & { Title?: ElementType<{ className?: string; children?: ReactNode }> }) {
  const { t } = useLingui();
  const { format, setDone, today } = useDaysHere();
  const { day, isDone } = entry;
  return (
    <div style={ink(source)} className="day-ink p-4">
      <div className="flex items-center justify-between gap-3 text-xs text-stone-600">
        <SourceLink source={source} />
        {day ? (
          <span className="shrink-0">{day === today ? t`Today` : format.day(day)}</span>
        ) : null}
      </div>
      <Title className="mt-2 text-base leading-snug font-semibold text-balance text-stone-950">
        <bdi>{entry.title}</bdi>
      </Title>
      <EntryFacts source={source} entry={entry} className="mt-2" />
      <More source={source} entry={entry} />
      <div className="mt-4 flex items-center gap-1.5 empty:hidden">
        {isDone ? (
          entry.canTick ? (
            <Button onClick={() => setDone(source, entry, false)}>
              <Trans>Mark as not done</Trans>
            </Button>
          ) : null
        ) : (
          <>
            <StartEntry source={source} entry={entry} variant="primary" />
            {entry.canMove ? <MoveMenu source={source} entry={entry} /> : null}
            {entry.canTick ? (
              <Button
                variant="ghost"
                className="ms-auto"
                onClick={() => setDone(source, entry, true)}
              >
                <Trans>Mark as done</Trans>
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** The next four weeks, each with what the move would do to it. */
function MoveMenu({ source, entry }: OfEntry) {
  const { t } = useLingui();
  const { today, on, format, move } = useDaysHere();
  const text = useRoomText();
  const choices = Array.from({ length: MOVE_DAYS }, (_, i) => addDays(today, i)).filter(
    (d) => d !== entry.day && canGoTo(entry, d, today),
  );
  // Nothing is left before the exam.
  if (choices.length === 0) return null;
  return (
    <MenuRoot>
      <MenuTrigger render={<Button more={<ChevronDownIcon size={10} />} />}>
        <Trans comment="Heading of a list of days to move a study plan item to">Move to</Trans>
      </MenuTrigger>
      <MenuPopup align="start" className="max-h-72 w-60 overflow-y-auto">
        {choices.map((day) => {
          const room = roomAfter(source, on(day), entry.minutes);
          const fits = typeof room === 'number' && room >= 0;
          return (
            <MenuItem key={day} onClick={() => move(source, entry, day)}>
              <span className="flex-1">{day === today ? t`Today` : format.day(day)}</span>
              <span className={fits ? 'font-medium' : 'text-stone-500'}>
                {room === null
                  ? null
                  : room === 'kept_free'
                    ? text.keptFree
                    : room === 'day_off'
                      ? text.dayOff
                      : room < 0
                        ? text.over(format.duration(-room))
                        : text.fits}
              </span>
            </MenuItem>
          );
        })}
      </MenuPopup>
    </MenuRoot>
  );
}

/** A deadline such as an exam on its day, the one solid block. Opens what it is of. */
export function DeadlineBlock({ source, entry }: OfEntry) {
  const { t } = useLingui();
  return (
    <button
      type="button"
      title={t`Open`}
      onClick={() => openSource(source)}
      style={ink(source)}
      className={
        'day-deadline block w-full cursor-pointer rounded-control bg-main px-2 py-1.5 text-start text-xs leading-4 text-main-words hover:bg-main-over'
      }
    >
      <span className="flex items-center gap-1.5">
        <ProjectDot />
        <Name>{entry.title}</Name>
      </span>
      <SourceName source={source} className="font-semibold" />
    </button>
  );
}

/** Why it is worth doing: the tutor’s reason, or what the learner can answer after the topic. */
function About({ children }: { children: string }) {
  return (
    <div className="mt-3 text-sm">
      <div dir="auto" className="day-name font-reading leading-relaxed text-stone-800">
        <RichMarkdown content={children} className="fairuz-prose-inherit" />
      </div>
    </div>
  );
}
