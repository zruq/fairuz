import { Button, changeItem, type ItemViewProps, openFile, useWords } from 'fairuz';
import {
  mentionOf,
  openNote,
  RememberKnown,
  StartChat,
  useNotesOnPages,
  usePageNames,
} from 'fairuz/next';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { carriedOver } from './carry-over';
import { directionOf } from './direction';
import { StoneIcon } from './icons';
import { useKeptInPlace } from './keep-in-place';
import { Line } from './line';
import {
  beginningOf,
  fileOf,
  isTold,
  type List,
  listIn,
  missingAtFirst,
  missingIn,
  type Note,
  type Part,
  type Reading,
  withAsked,
  withKnown,
  withReading,
} from './list';
import { noteId } from './margin-notes';
import { Told } from './shown';
import { Readings, SubjectLine } from './subject-line';
import * as words from './words';
import './know-first.css';

/** By item, the subjects that lie open: a tab that is not in front is taken down. */
const opened = new Map<string, ReadonlySet<string>>();

/**
 * What to know first: the contents of the book, open wherever it takes something for granted.
 * What the learner knows closes the gap, until the page is whole.
 */
export function ListView(props: ItemViewProps<List>) {
  const { data, onReady } = props;
  const { say } = useWords();
  const [list, setList] = useState(() => listIn(data));
  const latest = useRef(list);
  latest.current = list;
  useLayoutEffect(() => {
    onReady({
      // What lies open and where they are stays.
      show: (after, before) => {
        const next = carriedOver(latest.current, listIn(before), listIn(after));
        latest.current = next;
        setList(next);
        return next ?? after;
      },
    });
    return () => onReady(null);
  }, [onReady]);
  if (!list) return <p className="know-first-nothing">{say(words.nothing)}</p>;
  return (
    <Contents
      {...props}
      list={list}
      change={(how) => {
        const next = how(latest.current!);
        latest.current = next;
        setList(next);
        props.onChange(() => next);
      }}
    />
  );
}

function Contents({
  item,
  readOnly,
  header,
  subtitle,
  list,
  change,
}: ItemViewProps<List> & { list: List; change: (how: (list: List) => List) => void }) {
  const { say } = useWords();
  const { id, projectId } = item;
  const { book, parts } = list;
  const pageName = usePageNames(projectId);
  const onPages = useNotesOnPages(item);
  const missing = missingAtFirst(list);
  const [open, setOpen] = useState<ReadonlySet<string>>(
    // Only the first lies open at the start. After that nothing opens or closes by itself.
    () => opened.get(id) ?? new Set(missing.slice(0, 1).map((need) => need.id)),
  );
  useEffect(() => {
    opened.set(id, open);
  }, [id, open]);
  /** The note whose card was opened last. */
  const [shown, setShown] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const keepInPlace = useKeptInPlace(root);

  const direction = useMemo(() => directionOf(list), [list]);
  const beginsAt = beginningOf(list);
  /** For what is only done a while after the press: this view can be gone by then. */
  const changeLater = (how: (list: List) => List) =>
    void changeItem<List>({ kind: 'list', itemId: id }, (now) => how(listIn(now)!));
  const added = (reading: Reading, fileId: string) =>
    changeLater((now) => withReading(now, reading, fileId));

  return (
    <div ref={root} className="know-first">
      {subtitle && book.author ? createPortal(<bdi>{book.author}</bdi>, subtitle) : null}
      {header && parts.some((part) => missingIn(part).length > 0)
        ? createPortal(
            <StartChat
              projectId={projectId}
              message={say(words.pleasePlan, { item: mentionOf(item) })}
              variant="ghost"
            >
              {say(words.plan)}
            </StartChat>,
            header,
          )
        : null}
      <ol dir={direction} className="know-first-list">
        {parts.map((part, i) => [
          ...part.needs.map((need) =>
            isTold(need) ? (
              <li key={need.id} className="know-first-shown">
                <Told need={need} direction={direction} />
                {need.readings.length > 0 ? (
                  <Readings readings={need.readings} projectId={projectId} onAdded={added} />
                ) : null}
              </li>
            ) : (
              <SubjectLine
                key={need.id}
                need={need}
                item={item}
                readOnly={readOnly}
                isOpen={open.has(need.id)}
                isNext={missing[0]?.id === need.id}
                onKnow={() => change((now) => withKnown(now, need.id, !need.known))}
                onOpen={() =>
                  setOpen((before) => {
                    const after = new Set(before);
                    if (!after.delete(need.id)) after.add(need.id);
                    return after;
                  })
                }
                onAdded={added}
              />
            ),
          ),
          <PartLine
            key={part.id}
            list={list}
            part={part}
            pageName={pageName}
            begins={i === beginsAt}
            isReady={missing.length === 0}
            shown={shown}
            onPages={onPages}
            onOpenNote={(note, element) => {
              keepInPlace(element);
              setShown(note);
              openNote(id, note);
            }}
          />,
        ])}
      </ol>
      <RememberKnown
        itemId={id}
        known={
          readOnly
            ? []
            : parts
                .flatMap(({ needs }) => needs)
                .filter((need) => need.known && !isTold(need) && !list.remembered.includes(need.id))
        }
        onAnswer={(needIds) => changeLater((now) => withAsked(now, needIds))}
        className="know-first-remember"
      />
    </div>
  );
}

function PartLine({
  list,
  part,
  pageName,
  begins,
  isReady,
  shown,
  onPages,
  onOpenNote,
}: {
  list: List;
  part: Part;
  pageName: ReturnType<typeof usePageNames>;
  begins: boolean;
  /** Nothing is missing for where they begin. */
  isReady: boolean;
  shown: string | null;
  /** Until it is known which are, all of them. */
  onPages: ReadonlySet<string> | undefined;
  onOpenNote: (id: string, element: HTMLElement) => void;
}) {
  const { say } = useWords();
  const { number, title, pageNum, remark, notes } = part;
  const fileId = fileOf(list, part);
  /** Null when it is in no file here, and empty until that is known, so that nothing moves then. */
  const page = fileId && pageNum ? (pageName ? pageName(fileId, pageNum) : '') : null;
  const read = () => openFile(fileId!, pageNum);
  /** One that was taken off its page, or never got there, is said here instead. */
  const inMargin = (note: Note): string | undefined => {
    const id = noteId(list, part, note);
    const isThere = id && pageName?.(fileId!, note.pageNum) !== null && (onPages?.has(id) ?? true);
    return isThere ? id : undefined;
  };
  return (
    <li className="know-first-paper know-first-part">
      <span>{number ? <bdi>{number}</bdi> : null}</span>
      <div>
        {page !== null ? (
          <button type="button" className="know-first-part-title" onClick={read}>
            <Line>{title}</Line>
          </button>
        ) : (
          <span className="know-first-part-title">
            <Line>{title}</Line>
          </span>
        )}
        {remark ? (
          <p className="know-first-remark">
            <Line>{remark}</Line>
          </p>
        ) : null}
        {notes.length > 0 ? (
          <div className="know-first-notes">
            {notes.map((note) => {
              const id = inMargin(note);
              return id ? (
                <button
                  key={note.id}
                  type="button"
                  className="know-first-note"
                  aria-current={shown === id || undefined}
                  title={say(words.inMargin)}
                  onClick={(event) => onOpenNote(id, event.currentTarget)}
                >
                  <StoneIcon size={11} />
                  <Line>{note.name}</Line>
                </button>
              ) : (
                <p key={note.id} className="know-first-remark">
                  <b>
                    <bdi>{note.name}</bdi>
                  </b>{' '}
                  <Line>{note.text}</Line>
                </p>
              );
            })}
          </div>
        ) : null}
        {begins && page !== null ? (
          <Button
            variant={isReady ? 'primary' : 'secondary'}
            className="know-first-start"
            onClick={read}
          >
            {say(words.start)}
          </Button>
        ) : null}
      </div>
      <span>{page ? <bdi>{page}</bdi> : null}</span>
    </li>
  );
}
