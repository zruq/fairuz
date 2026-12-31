import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { dayOf, daysBetween, type MarkedText, type Resource, weekdayOf } from '@fairuz/contracts';
import { type MouseEvent, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { chaptersOf } from '../../lib/outline.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { directionOfFile, directionOfText } from '../../lib/text-direction.ts';
import { useMistakeDrafts } from '../../state/mistake-drafts.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { Button } from '../ui/button.tsx';
import { TextLink } from '../ui/text-link.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Card } from './card.tsx';
import { ChapterList, FileCover, GoOver } from './cards.tsx';
import { Progress } from './go-on.tsx';
import { entriesOf, type Entry, piecesOf } from './in-sentences.ts';
import { NoteText } from './note-text.tsx';
import { useOnlyType } from './only-type.tsx';
import { Passage } from './passage.tsx';
import { usePageOfFile, usePageText, useShortFact, useWhen } from './thing-parts.tsx';
import {
  type ChatThing,
  type HighlightThing,
  inSection,
  isAbout,
  type MistakeThing,
  pageOf,
  type Thing,
  typeOf,
} from './things.ts';
import { Tile } from './tile.tsx';

type Open = (thing: Thing) => void;

export function FileList({
  files,
  things,
  onOpen,
}: {
  files: readonly Resource[];
  things: readonly Thing[];
  onOpen: (file: Resource, page?: number) => void;
}) {
  return (
    <section className="ov-card ov-files">
      <ul>
        {files.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            things={things.filter((thing) => isAbout(thing, file.id))}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function FileRow({
  file,
  things,
  onOpen,
}: {
  file: Resource;
  things: readonly Thing[];
  onOpen: (file: Resource, page?: number) => void;
}) {
  const { t } = useLingui();
  const { list } = useFormatters();
  const when = useWhen();
  const pageOfFile = usePageOfFile();
  const [isOpen, setOpen] = useState(false);
  const highlights = inSection(things, 'highlights').length;
  const chats = inSection(things, 'chats').length;
  const left = [
    highlights > 0
      ? t({ message: plural(highlights, { one: '# highlight', other: '# highlights' }) })
      : null,
    chats > 0 ? t({ message: plural(chats, { one: '# chat', other: '# chats' }) }) : null,
  ].filter((words) => words !== null);
  const { pageCount } = file;
  const page = pageOf(file);
  const isNew = file.lastPage === null;
  const hasContents = file.toc.length > 1;
  return (
    <li>
      <div className="ov-file-line">
        <button type="button" className="ov-file-name" onClick={() => onOpen(file)}>
          <span>
            <FileCover file={file} />
          </span>
          <bdi>{file.title}</bdi>
        </button>
        <span className="ov-file-at">
          {isNew
            ? pageCount
              ? t({ message: plural(pageCount, { one: '# page', other: '# pages' }) })
              : null
            : pageOfFile(file, page)}
          {isNew ? null : <Progress page={page} pageCount={file.pageCount} />}
        </span>
        <span className="ov-meta">{list(left, { style: 'short', type: 'unit' })}</span>
        <span className="ov-meta">
          <span className="first-letter:uppercase">
            {file.lastViewedAt ? when(file.lastViewedAt) : t`Not opened yet`}
          </span>
        </span>
        {hasContents ? (
          <Button
            variant="ghost"
            aria-expanded={isOpen}
            aria-label={t({
              message: `Contents of ${ph({ title: file.title })}`,
              comment: 'Shows the chapters of a file; {title} is its name',
            })}
            title={t({ message: 'Contents', context: 'PDF table of contents' })}
            icon={<ChevronDownIcon size={16} className={isOpen ? 'rotate-180' : ''} />}
            onClick={() => setOpen(!isOpen)}
          />
        ) : (
          <span />
        )}
      </div>
      {isOpen ? (
        <div className="ov-file-contents">
          <ChapterList
            file={file}
            onOpen={onOpen}
            countIn={(from, to) => {
              const count = things.filter(
                (one) => one.page && one.page >= from && one.page <= to,
              ).length;
              return count > 0
                ? t({
                    message: plural(count, { one: '# item', other: '# items' }),
                    comment: 'How many highlights, chats and such they left in a chapter',
                  })
                : null;
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Today, yesterday, this week, and then by month. */
function usePeriods() {
  const { t } = useLingui();
  const format = useDayFormat();
  const { date } = useFormatters();
  const today = useToday();
  return <T extends Thing>(things: readonly T[]) => {
    /** `when` is what the name of its period leaves open: the hour, the day of the week or the date. */
    const groups = new Map<string, { name: string; things: { thing: T; when: string }[] }>();
    for (const thing of things) {
      const day = dayOf(new Date(thing.at));
      const ago = daysBetween(day, today);
      const [key, name, when] =
        ago <= 1
          ? [
              day,
              ago <= 0 ? t`Today` : format.inDays(-1),
              date(thing.at, { hour: 'numeric', minute: '2-digit' }),
            ]
          : ago < 7
            ? [
                'week',
                t({ message: 'Earlier this week', comment: 'The last seven days' }),
                format.weekday(weekdayOf(day), 'long'),
              ]
            : [day.slice(0, 7), format.month(day), format.dayMonth(day)];
      const group = groups.get(key) ?? { name, things: [] };
      group.things.push({ thing, when });
      groups.set(key, group);
    }
    return [...groups].map(([key, group]) => ({ key, ...group }));
  };
}

export function ChatList({
  things,
  files,
  onOpen,
}: {
  things: readonly ChatThing[];
  files: readonly Resource[];
  onOpen: Open;
}) {
  const periods = usePeriods();
  const shortFact = useShortFact();
  return periods(things).map(({ key, name, things: chats }) => (
    <Card key={key} title={<span className="ov-period">{name}</span>} className="ov-chats">
      <ul className="ov-rows">
        {chats.map(({ thing, when }) => {
          const file = files.find(({ id }) => id === thing.fileId);
          const fact = shortFact(thing);
          return (
            <li key={thing.key}>
              <button
                type="button"
                dir={directionOfText(thing.title)}
                className="ov-row"
                onClick={() => onOpen(thing)}
              >
                <span className="ov-row-head">
                  <bdi>{thing.title}</bdi>
                  <span className="ov-meta">
                    {fact && !file ? <bdi>{fact}</bdi> : null}
                    <bdi>{when}</bdi>
                  </span>
                </span>
                {thing.lastWords ? (
                  <span className="ov-last-words" dir="auto">
                    <MathLabel text={thing.lastWords} />
                  </span>
                ) : null}
                {file ? (
                  <span className="ov-meta">
                    <bdi>{file.title}</bdi>
                    {fact ? <bdi>{fact}</bdi> : null}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  ));
}

/** Every passage in full, in its sentence and in the order of its file, with the note to it below. */
export function Notebook({
  things,
  sentences,
  files,
  onOpen,
}: {
  things: readonly HighlightThing[];
  sentences: readonly MarkedText[];
  files: readonly Resource[];
  onOpen: Open;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  return files.map((file) => {
    const own = things
      .filter(({ fileId }) => fileId === file.id)
      .toSorted((a, b) => (a.page ?? 0) - (b.page ?? 0) || topOf(a) - topOf(b));
    const highlights = own.length;
    if (highlights === 0) return null;
    const dir = directionOfFile(file, own.map(({ title }) => title).join(' '));
    const chapters = chaptersOf(file.toc, file.pageCount).flatMap((chapter) => {
      const marks = own.filter(({ page }) => page && page >= chapter.from && page <= chapter.to);
      return marks.length > 0 ? [{ ...chapter, marks }] : [];
    });
    return (
      <section key={file.id} dir={dir} className="ov-card ov-book">
        <header>
          <FileCover file={file} />
          <h2>
            <bdi>{file.title}</bdi>
            <span className="ov-meta">
              <bdi>
                {t({ message: plural(highlights, { one: '# highlight', other: '# highlights' }) })}
              </bdi>
            </span>
          </h2>
        </header>
        {chapters.map(({ title, from, marks }) => (
          <div
            key={`${from} ${title}`}
            className="ov-book-part"
            data-whole={title === null && chapters.length === 1 ? '' : undefined}
          >
            <h3>{title ? <bdi>{title}</bdi> : null}</h3>
            <ul>
              {entriesOf(marks, sentences).map(({ things: own, sentence }) => (
                <li key={own[0]!.key}>
                  <Marked
                    things={own}
                    sentence={sentence}
                    page={pages.name(file.id, own[0]!.page ?? 1)}
                    onOpen={onOpen}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    );
  });
}

/**
 * What was highlighted, black in a grey sentence, with what they wrote to it. Several in one sentence
 * each lead to their own place.
 */
function Marked({ things, sentence, page, onOpen }: Entry & { page: string; onOpen: Open }) {
  const first = things[0]!;
  const words =
    sentence &&
    piecesOf(sentence).map(({ words: piece, id }, i) => {
      const thing = things.find(({ key }) => key === id);
      if (!thing) return piece;
      return things.length > 1 ? (
        <TextLink key={i} className="ov-marked" onClick={() => onOpen(thing)}>
          {piece}
        </TextLink>
      ) : (
        <b key={i} className="ov-marked">
          {piece}
        </b>
      );
    });
  const body = (
    <>
      {words ? (
        <span
          dir={sentence ? directionOfText(sentence.text) : undefined}
          className="ov-passage is-sentence"
          data-whole
        >
          {words}
        </span>
      ) : (
        <Passage thing={first} isWhole />
      )}
      <span className="ov-meta">{page}</span>
      {things.map(({ key, note }) =>
        note ? (
          <span key={key} dir={directionOfText(note)} data-to={key} className="ov-margin">
            <NoteText text={note} />
          </span>
        ) : null,
      )}
    </>
  );
  // The keyboard has a link for each. Beside them a note leads to its own, and the rest to the first.
  const besideLinks = ({ target }: MouseEvent<HTMLElement>) => {
    if (!(target instanceof Element) || target.closest('[role="link"]')) return;
    if (getSelection()?.isCollapsed === false) return;
    const to = target.closest<HTMLElement>('[data-to]')?.dataset.to;
    onOpen(things.find(({ key }) => key === to) ?? first);
  };
  return things.length > 1 ? (
    <div className="ov-row" onClick={besideLinks}>
      {body}
    </div>
  ) : (
    <button type="button" className="ov-row" onClick={() => onOpen(first)}>
      {body}
    </button>
  );
}

const topOf = ({ crop: { spot } }: HighlightThing) =>
  spot.in === 'page' ? spot.bbox.y : spot.start;

export function TileList({ things, onOpen }: { things: readonly Thing[]; onOpen: Open }) {
  const { only } = useOnlyType(things);
  return (
    <section className="ov-card ov-all-tiles">
      <div className="ov-tiles">
        {things
          .filter((thing) => !only || typeOf(thing) === only.type)
          .map((thing) => (
            <Tile key={thing.key} thing={thing} onOpen={onOpen} />
          ))}
      </div>
    </section>
  );
}

export function MistakeList({
  things,
  over,
  onOpen,
  onGoOver,
}: {
  things: readonly MistakeThing[];
  /** They no longer make these, and they are out of the way. */
  over: readonly MistakeThing[];
  onOpen: Open;
  onGoOver: () => void;
}) {
  const { t } = useLingui();
  return (
    <>
      {things.length > 0 ? (
        <section className="ov-card ov-mistakes">
          <header>
            <p>
              <Trans comment="Over a list of mistakes, each with what they said and what holds">
                What tripped you up, and what to remember instead.
              </Trans>
            </p>
            <GoOver variant="primary" onClick={onGoOver} />
          </header>
          <ul>
            {things.map((thing) => (
              <li key={thing.key}>
                <MistakeRow thing={thing} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {over.length > 0 ? (
        <Card
          title={t({ message: 'Put away', comment: 'Mistakes the learner no longer makes' })}
          count={over.length}
          className="ov-mistakes is-over"
        >
          <ul>
            {over.map((thing) => (
              <li key={thing.key}>
                <MistakeRow thing={thing} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}

/** What they said, struck out, and what holds instead, unless that is for them to find. */
function MistakeRow({ thing, onOpen }: { thing: MistakeThing; onOpen: Open }) {
  const { t } = useLingui();
  const pageText = usePageText();
  // While they write about it on its page, that covers it as well.
  const isWriting = useMistakeDrafts((drafts) => thing.artifact.id in drafts);
  const { title, said, points, cleared } = thing;
  const right = isWriting ? null : thing.right;
  return (
    <button
      type="button"
      dir={directionOfText([title, said, right].join(' '))}
      className="ov-row"
      onClick={() => onOpen(thing)}
    >
      <span className="ov-row-head">
        <bdi>{title}</bdi>
        {cleared > 0 && points > 1 && !thing.isOver ? (
          <span className="ov-meta">
            <bdi>
              {t({
                message: `${ph({ cleared })} of ${ph({ total: points })} cleared up`,
                comment:
                  'Beside a mistake with several parts: how many of them the learner has said right since',
              })}
            </bdi>
          </span>
        ) : null}
        {thing.fileId && thing.page ? (
          <span className="ov-meta">{pageText(thing.fileId, thing.page)}</span>
        ) : null}
      </span>
      {said ? (
        <span dir="auto" className="ov-said">
          <MathLabel text={said} />
        </span>
      ) : null}
      {right ? (
        <span dir="auto" className="ov-right">
          <MathLabel text={right} />
        </span>
      ) : null}
    </button>
  );
}
