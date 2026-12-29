import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { daysBetween, type ReadingDay, type Resource } from '@fairuz/contracts';
import { useMemo, useState } from 'react';
import { useDrawingImageUrlBuilder } from '../../state/use-workbench-data.ts';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { usePages } from '../../lib/pages-text.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { PageLook } from './page-look.tsx';
import { Passage } from './passage.tsx';
import {
  mostTelling,
  type PartOfDay,
  partOf,
  partOfDay,
  type Session,
  sessionsOf,
} from './sessions.ts';
import { ThingIcon, usePageText, useShortFact, useStanding } from './thing-parts.tsx';
import { type HighlightThing, pageOf, type Thing } from './things.ts';
import { TileLook } from './tile.tsx';
import type { OverviewActions } from './use-overview.ts';

const PARTS_OF_DAY = {
  morning: msg({ message: 'Morning', comment: 'When something was read or made' }),
  afternoon: msg({ message: 'Afternoon', comment: 'When something was read or made' }),
  evening: msg({ message: 'Evening', comment: 'When something was read or made' }),
  night: msg({ message: 'Night', comment: 'When something was read or made' }),
} satisfies Record<PartOfDay, MessageDescriptor>;

/** Study sessions, day by day. */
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
  const today = useToday();
  const format = useDayFormat();
  const days = useMemo(() => {
    const byDay = new Map<string, Session[]>();
    for (const session of sessionsOf(files, things, reading)) {
      byDay.set(session.day, [...(byDay.get(session.day) ?? []), session]);
    }
    return [...byDay];
  }, [files, things, reading]);
  return days.map(([day, sessions]) => {
    const ago = daysBetween(day, today);
    // Near days go by their name, and the others by their date.
    const [first, second] =
      ago < 2 ? [format.inDays(-ago), format.longDay(day)] : [format.longDay(day), null];
    return (
      <section key={day} className="ov-card ov-day">
        <header>
          <h2>
            <span className="ov-period">{first}</span>
          </h2>
          {second ? <span className="ov-meta">{second}</span> : null}
        </header>
        {sessions.map((session, i) => {
          const part = session.from && partOfDay(session.from);
          const before = sessions[i - 1]?.from;
          return (
            <SessionRow
              key={session.key}
              session={session}
              marks={things.filter((thing): thing is HighlightThing => thing.kind === 'highlight')}
              // Said once for several in a row.
              part={part && !(before && partOfDay(before) === part) ? part : null}
              actions={actions}
            />
          );
        })}
      </section>
    );
  });
}

function SessionRow({
  session,
  marks,
  part,
  actions,
}: {
  session: Session;
  marks: readonly HighlightThing[];
  part: PartOfDay | null;
  actions: OverviewActions;
}) {
  const { t } = useLingui();
  const pagesText = usePages();
  const pageText = usePageText();
  const shortFact = useShortFact();
  const standing = useStanding();
  const [pointed, setPointed] = useState<Thing | null>(null);
  const { file, things, pages } = session;
  const passages = things.filter((thing): thing is HighlightThing => thing.kind === 'highlight');
  const [lead] = things;
  const others = things.filter((thing) => thing.kind !== 'highlight' && (file || thing !== lead));
  const section = partOf(session);
  const title = file ? (section ?? file.title) : (lead?.title ?? '');
  const open = () => {
    if (file) actions.openFile(file, pages?.[1]);
    else if (lead) actions.open(lead);
  };
  // Without a page there is nothing of the file to show, such as after a quiz.
  const shown = pointed ?? mostTelling(session) ?? (pages ? null : (lead ?? null));
  /** Pointing at something, or reaching it with the keyboard, shows it in the picture. */
  const points = (thing: Thing) => ({
    onPointerEnter: () => setPointed(thing),
    onFocus: () => setPointed(thing),
    onBlur: () => setPointed(null),
    onClick: () => actions.open(thing),
  });
  const span =
    file && pages ? pagesText({ resourceId: file.id, from: pages[0], to: pages[1] }) : null;
  return (
    <article
      dir={directionOfText(title)}
      className="ov-session"
      onPointerLeave={() => setPointed(null)}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={title}
        className="ov-session-look"
        onClick={() => (shown ? actions.open(shown) : open())}
      >
        <Picture file={file} thing={shown} page={pages?.[1] ?? null} marks={marks} />
      </button>
      <div className="ov-session-words">
        <h3>
          <button type="button" onClick={open}>
            <bdi>{title}</bdi>
          </button>
        </h3>
        <p className="ov-meta">
          {file ? (
            <>
              {section ? <bdi>{file.title}</bdi> : null}
              {span ? <span>{span}</span> : null}
            </>
          ) : lead ? (
            <span>
              <bdi>{standing(lead)}</bdi>
            </span>
          ) : null}
        </p>
        {passages.length + others.length > 0 ? (
          <div
            className="ov-session-left"
            data-both={(passages.length > 0 && others.length > 0) || undefined}
          >
            {passages.length > 0 ? (
              <ul>
                {passages.map((thing) => (
                  <li key={thing.key}>
                    <button
                      type="button"
                      dir={directionOfText(thing.title)}
                      className="ov-line is-passage"
                      {...points(thing)}
                    >
                      <Passage thing={thing} />
                      <span>{thing.page ? pageText(thing.crop.resourceId, thing.page) : null}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {others.length > 0 ? (
              <ul>
                {others.map((thing) => (
                  <li key={thing.key}>
                    <button
                      type="button"
                      dir={directionOfText(thing.title)}
                      className="ov-line"
                      {...points(thing)}
                    >
                      <ThingIcon thing={thing} />
                      <bdi>{thing.title}</bdi>
                      <span>
                        <bdi>{thing.kind === 'quiz' ? standing(thing) : shortFact(thing)}</bdi>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <span className="ov-meta ov-session-when">{part ? t(PARTS_OF_DAY[part]) : null}</span>
    </article>
  );
}

/** What one knows it by: a drawing, the page it is about, or the thing itself. */
function Picture({
  file,
  thing,
  page,
  marks,
}: {
  file: Resource | null;
  thing: Thing | null;
  page: number | null;
  marks: readonly HighlightThing[];
}) {
  const urlOf = useDrawingImageUrlBuilder();
  const drawing = thing?.kind === 'item' && thing.item.imageDrawingId;
  const picture = drawing ? urlOf(drawing) : null;
  if (picture) return <img src={picture} alt="" loading="lazy" draggable={false} />;
  const isAboutPage = thing?.kind === 'highlight' || thing?.kind === 'chat' || !thing;
  if (file && isAboutPage) {
    const at = (thing?.fileId === file.id && thing.page) || page || pageOf(file);
    return (
      <PageLook
        key={`${file.id} ${at}`}
        file={file}
        page={at}
        isSmall
        marks={marks.filter((mark) => mark.fileId === file.id && mark.page === at).toReversed()}
        about={thing?.kind === 'highlight' ? thing : undefined}
      />
    );
  }
  return thing ? <TileLook thing={thing} /> : null;
}
