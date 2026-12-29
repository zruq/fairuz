import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { daysBetween, type ReadingDay, type Resource } from '@fairuz/contracts';
import { type ReactNode, useMemo } from 'react';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { usePages } from '../../lib/pages-text.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { BookIcon } from '../ui/icons.tsx';
import { diaryOf, type PartOfDay, type Read } from './diary.ts';
import { Passage } from './passage.tsx';
import { ThingIcon, useNameOfType, useShortFact, useStanding } from './thing-parts.tsx';
import type { Thing } from './things.ts';
import type { OverviewActions } from './use-overview.ts';

const PARTS_OF_DAY = {
  morning: msg({ message: 'Morning', comment: 'When something was read or made' }),
  afternoon: msg({ message: 'Afternoon', comment: 'When something was read or made' }),
  evening: msg({ message: 'Evening', comment: 'When something was read or made' }),
  night: msg({ message: 'Night', comment: 'When something was read or made' }),
} satisfies Record<PartOfDay, MessageDescriptor>;

/** What was done, day by day: a line for each thing, that says first what it is. */
export function DayList({
  files,
  things,
  reading,
  actions,
}: {
  files: readonly Resource[];
  things: readonly Thing[];
  reading: readonly ReadingDay[];
  actions: OverviewActions;
}) {
  const { t } = useLingui();
  const today = useToday();
  const format = useDayFormat();
  const days = useMemo(() => diaryOf(files, things, reading), [files, things, reading]);
  return (
    <div className="ov-card ov-days">
      {days.map(({ day, read, parts }) => {
        const ago = daysBetween(day, today);
        // Near days go by their name, and the others by their date.
        const [first, second] =
          ago < 2 ? [format.inDays(-ago), format.longDay(day)] : [format.longDay(day), null];
        return (
          <section key={day} className="ov-day">
            <header>
              <h2>
                <span className="ov-period">{first}</span>
              </h2>
              {second ? <span className="ov-meta">{second}</span> : null}
            </header>
            <div>
              {read.length > 0 ? (
                <ul>
                  {read.map((one) => (
                    <ReadLine
                      key={one.file.id}
                      read={one}
                      isOnly={files.length === 1}
                      onOpen={actions.openFile}
                    />
                  ))}
                </ul>
              ) : null}
              {parts.map(({ part, things: own }, i) => (
                <div key={i}>
                  {/* Where it tells two of them apart. */}
                  {parts.length > 1 ? <h3>{t(PARTS_OF_DAY[part])}</h3> : null}
                  <ul>
                    {own.map((thing) => (
                      <ThingLine key={thing.key} thing={thing} onOpen={actions.open} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ReadLine({
  read: { file, pages, part },
  isOnly,
  onOpen,
}: {
  read: Read;
  /** Of the one file there is, the name says nothing beside its part. */
  isOnly: boolean;
  onOpen: OverviewActions['openFile'];
}) {
  const pagesText = usePages();
  const [from, to] = pages;
  const title = part ?? file.title;
  return (
    <Line
      dir={directionOfText(title)}
      icon={<BookIcon size={14} />}
      type={<Trans comment="Before the name of a chapter: what was done on a day">Reading</Trans>}
      fact={pagesText({ resourceId: file.id, from, to })}
      onClick={() => onOpen(file, to)}
    >
      <span className="ov-entry-name">
        <bdi>{title}</bdi>
        {part && !isOnly ? <bdi className="ov-entry-in">{file.title}</bdi> : null}
      </span>
    </Line>
  );
}

function ThingLine({ thing, onOpen }: { thing: Thing; onOpen: OverviewActions['open'] }) {
  const nameOfType = useNameOfType();
  const standing = useStanding();
  const shortFact = useShortFact();
  return (
    <Line
      dir={directionOfText(thing.title)}
      icon={<ThingIcon thing={thing} />}
      type={nameOfType(thing)}
      fact={thing.kind === 'quiz' ? standing(thing) : shortFact(thing)}
      onClick={() => onOpen(thing)}
    >
      {thing.kind === 'highlight' ? (
        <Passage thing={thing} />
      ) : (
        <span className="ov-entry-name">
          <bdi>{thing.title}</bdi>
        </span>
      )}
    </Line>
  );
}

function Line({
  dir,
  icon,
  type,
  fact,
  onClick,
  children,
}: {
  dir: ReturnType<typeof directionOfText>;
  icon: ReactNode;
  type: ReactNode;
  /** Where it is, or how it went. */
  fact: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <li>
      <button type="button" dir={dir} className="ov-row ov-entry" onClick={onClick}>
        <span className="ov-entry-type">
          {icon}
          <bdi>{type}</bdi>
        </span>
        {children}
        <span className="ov-meta">
          <bdi>{fact}</bdi>
        </span>
      </button>
    </li>
  );
}
