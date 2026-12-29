import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { dayOf, daysBetween, type Resource } from '@fairuz/contracts';
import { useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { stripMarkdownForPreview } from '../../lib/note-text.ts';
import { chaptersOf } from '../../lib/outline.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Card } from './card.tsx';
import { ChapterList, FileCover, GoOver } from './cards.tsx';
import { Progress } from './go-on.tsx';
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
            icon={<ChevronDownIcon size={14} className={isOpen ? 'rotate-180' : ''} />}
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
  const today = useToday();
  return (things: readonly Thing[]): Array<{ key: string; name: string; things: Thing[] }> => {
    const groups = new Map<string, { name: string; things: Thing[] }>();
    for (const thing of things) {
      const day = dayOf(new Date(thing.at));
      const ago = daysBetween(day, today);
      const [key, name] =
        ago <= 1
          ? [day, ago <= 0 ? t`Today` : format.inDays(-1)]
          : ago < 7
            ? ['week', t({ message: 'Earlier this week', comment: 'The last seven days' })]
            : [day.slice(0, 7), format.month(day)];
      const group = groups.get(key) ?? { name, things: [] };
      group.things.push(thing);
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
        {chats.map((thing) => (
          <li key={thing.key}>
            <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
              <span>
                <span className="ov-row-head">
                  <bdi>{thing.title}</bdi>
                </span>
                <span className="ov-snippet" dir="auto">
                  {thing.kind === 'chat' ? thing.lastWords : null}
                </span>
              </span>
              <span className="ov-meta">
                <bdi>
                  {files.find(({ id }) => id === thing.fileId)?.title ?? (
                    <Trans>Whole project</Trans>
                  )}
                </bdi>
                <span>{shortFact(thing)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  ));
}

/** Every passage in full, in the order of its file, with their notes in the margin. */
export function Notebook({
  things,
  files,
  onOpen,
}: {
  things: readonly HighlightThing[];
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
    const chapters = chaptersOf(file.toc, file.pageCount).flatMap((chapter) => {
      const marks = own.filter(({ page }) => page && page >= chapter.from && page <= chapter.to);
      return marks.length > 0 ? [{ ...chapter, marks }] : [];
    });
    return (
      <section key={file.id} className="ov-card ov-book">
        <header>
          <FileCover file={file} />
          <h2>
            <bdi>{file.title}</bdi>
            <span className="ov-meta">
              {t({ message: plural(highlights, { one: '# highlight', other: '# highlights' }) })}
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
              {marks.map((thing) => (
                <li key={thing.key}>
                  <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
                    <Passage thing={thing} isWhole />
                    <span className="ov-meta">{pages.name(file.id, thing.page ?? 1)}</span>
                  </button>
                  {thing.note ? (
                    <p dir="auto" className="ov-margin">
                      {thing.note
                        .split(/\n+/)
                        .map((line) => stripMarkdownForPreview(line))
                        .filter(Boolean)
                        .join(' ')}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    );
  });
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
  const pageText = usePageText();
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
                <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
                  <span className="ov-row-head">
                    <bdi>{thing.title}</bdi>
                    {thing.fileId && thing.page ? (
                      <span className="ov-meta">{pageText(thing.fileId, thing.page)}</span>
                    ) : null}
                  </span>
                  {thing.said ? (
                    <span dir="auto" className="ov-said">
                      <MathLabel text={thing.said} />
                    </span>
                  ) : null}
                  {thing.right ? (
                    <span dir="auto" className="ov-right">
                      <MathLabel text={thing.right} />
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {over.length > 0 ? (
        <Card
          title={t({ message: 'Put away', comment: 'Mistakes the learner no longer makes' })}
          count={over.length}
        >
          <ul className="ov-rows">
            {over.map((thing) => (
              <li key={thing.key}>
                <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
                  <span className="ov-row-head">
                    <bdi>{thing.title}</bdi>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
