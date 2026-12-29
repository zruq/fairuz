import { Popover } from '@base-ui/react/popover';
import type { ShownDayEntry } from 'fairuz/next';
import type { ReactNode } from 'react';
import { directionOfText } from '../../lib/text-direction.ts';
import type { ShownSource } from './day-sources.ts';
import { DoneBox, ink, Name, SourceName } from './parts.tsx';
import { useDaysHere } from './days-context.ts';
import { EntryPages } from './item-source.tsx';
import { EntryPopup, StartEntry, useOpenEntry } from './popups.tsx';

interface DayRowProps {
  source: ShownSource;
  entry: ShownDayEntry;
  /** It has a button to start. */
  isNext: boolean;
}

function Row({ source, entry, isNext, children }: DayRowProps & { children: ReactNode }) {
  return (
    <li
      dir={directionOfText(entry.title)}
      style={ink(source)}
      className="day-ink"
      data-done={entry.isDone ? '' : undefined}
    >
      <span className="grid min-h-5 place-items-center">
        <DoneBox source={source} entry={entry} />
      </span>
      {children}
      {isNext ? <StartEntry source={source} entry={entry} /> : null}
    </li>
  );
}

/** Something to do on a day, on Projects Home. Its name opens all about it. */
export function DayRow({ hasName, ...row }: DayRowProps & { hasName: boolean }) {
  const { source, entry } = row;
  return (
    <Row {...row}>
      <Popover.Root>
        <Popover.Trigger data-source={source.id} data-items={entry.id}>
          <Name className="line-clamp-2">{entry.title}</Name>
          <small>
            {hasName ? <SourceName source={source} /> : null}
            <Time entry={entry} />
          </small>
        </Popover.Trigger>
        <EntryPopup source={source} entry={entry} side="inline-start" />
      </Popover.Root>
    </Row>
  );
}

/**
 * The same on the page of its project, where its name starts it. Moving it stays on Projects Home,
 * where there is an Undo for that (`LastChange`).
 */
export function DayRowInProject(row: DayRowProps) {
  const { source, entry } = row;
  const open = useOpenEntry(row);
  return (
    <Row {...row}>
      <button type="button" onClick={open}>
        <Name className="line-clamp-2">{entry.title}</Name>
        <small>
          {source.ownName ? <Name>{source.ownName}</Name> : null}
          <EntryPages sourceId={source.id} entryId={entry.id} />
          <Time entry={entry} />
        </small>
      </button>
    </Row>
  );
}

/** Nothing where nobody said how long it takes. */
function Time({ entry: { minutes } }: Pick<DayRowProps, 'entry'>) {
  const { format } = useDaysHere();
  return minutes > 0 ? <bdi className="shrink-0">{format.duration(minutes)}</bdi> : null;
}
