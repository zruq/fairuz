import {
  isPartUnderWay,
  type PartWork,
  quizOfPart,
  takesSeveral,
  type WorkPart,
} from '@fairuz/contracts';
import { type CSSProperties, useState } from 'react';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { useOpenItemsData } from '../../state/plugin-items.ts';
import {
  useArtifactDetailData,
  useArtifactsData,
  useDrawingImageUrlBuilder,
  useNotePageDetailData,
  useNotePagesData,
  usePagePreviewUrlBuilder,
} from '../../state/use-workbench-data.ts';
import { FairuzMark } from '../brand/fairuz-mark.tsx';
import { askedIn } from '../artifacts/quiz/quiz-logic.ts';
import { QuizText } from '../artifacts/quiz/quiz-text.tsx';
import { RichMarkdown } from '../rich-markdown.tsx';
import { ArrowUpIcon, SearchIcon } from '../ui/icons.tsx';
import { DoneInk } from './done-ink.tsx';
import { type Face, frontOf, keyOf, sheetsOf } from './sheet-faces.ts';
import './work-sheets.css';

const RATIO = 1.28;
/** How wide a sheet is when it is read, which is then made small. */
const READ_WIDTH = 250;
/** The corners of a chat, as a part of its width. Paper has nearly none. */
const CHAT_CORNER = 0.1;
/** More than a sheet has room for. */
const MOST_TEXT = 700;

interface FaceProps {
  part: WorkPart;
  /** Where they are with it. Null before they begin. */
  place: PartWork | null;
  projectId: string;
  /** Too small to read: its shape is enough. */
  isSmall: boolean;
}

const isOver = (part: WorkPart, place: PartWork | null): boolean =>
  part.isDone && !isPartUnderWay(part, place);

/** Up to this width only the shape of what is on a sheet can be seen. */
const SMALL = 60;

/**
 * The sheets of a part on top of each other: its pages, note, drawing or quiz themselves. On what is
 * done there is a tick.
 */
export function WorkSheets({
  sourceId,
  part,
  place,
  projectId,
  width,
  front = frontOf(part, place),
}: Omit<FaceProps, 'isSmall'> & {
  /** What the part is of, for `movingSheet`. */
  sourceId: string;
  width: number;
  /** The one on top. */
  front?: string | null;
}) {
  const isSmall = width < SMALL;
  // How far each one sticks out from under the one before.
  const peek = isSmall ? { x: 3, y: 3 } : { x: 10, y: Math.round(width * 0.16) };
  const sheets = sheetsOf(part);
  const at = Math.max(
    0,
    sheets.findIndex((face) => keyOf(face) === front),
  );
  const depth = Math.max(0, sheets.length - 1);
  // A slide keeps its own shape, known once a page of its file is here.
  const [shapes, setShapes] = useState<Record<string, number>>({});
  const heightOf = (face: Face) =>
    width * ((face.kind === 'page' ? shapes[face.resourceId] : undefined) ?? RATIO);
  const height = Math.max(0, ...sheets.map(heightOf));
  const isDone = isOver(part, place);
  return (
    <div
      aria-hidden
      className="relative shrink-0"
      style={{ width: width + depth * peek.x, height: height + depth * peek.y }}
    >
      {sheets.map((face, i) => {
        const under = (i - at + sheets.length) % sheets.length;
        const spot: CSSProperties = {
          insetInlineStart: under * peek.x,
          top: (depth - under) * peek.y,
          zIndex: sheets.length - under,
        };
        return (
          <div
            key={keyOf(face)}
            className={`work-place ${under === 0 && !isSmall ? 'work-front' : ''}`}
            data-source={sourceId}
            data-part={part.id}
            style={spot}
          >
            <div
              className={`work-sheet ${face.kind === 'talk' ? 'fairuz-on-ink' : ''}`}
              data-paper={face.kind === 'page' || undefined}
              style={{
                width,
                height: heightOf(face),
                borderRadius: face.kind === 'talk' ? width * CHAT_CORNER : undefined,
              }}
            >
              {/* Of a small one below, only an edge is seen. */}
              {isSmall && under > 0 ? null : face.kind === 'page' ? (
                <PageFace
                  resourceId={face.resourceId}
                  page={face.page}
                  onSlide={(ratio) => setShapes((all) => ({ ...all, [face.resourceId]: ratio }))}
                />
              ) : (
                <div
                  className="work-sheet-in"
                  style={{
                    width: READ_WIDTH,
                    height: READ_WIDTH * RATIO,
                    scale: String(width / READ_WIDTH),
                  }}
                >
                  <StepFace
                    face={face}
                    part={part}
                    place={place}
                    projectId={projectId}
                    isSmall={isSmall}
                  />
                </div>
              )}
              {isDone && under === 0 && !isSmall ? (
                <DoneInk className="absolute end-3 bottom-3 w-12" />
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A page of the book. Blank paper when its file is not where it was. */
function PageFace({
  resourceId,
  page,
  onSlide,
}: {
  resourceId: string;
  page: number;
  onSlide: (ratio: number) => void;
}) {
  const src = usePagePreviewUrlBuilder()(resourceId, page);
  const [isMissing, setMissing] = useState(false);
  if (!src || isMissing) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
        if (naturalWidth > naturalHeight) onSlide(naturalHeight / naturalWidth);
      }}
      onError={() => setMissing(true)}
      className="size-full object-cover object-top"
    />
  );
}

function StepFace({
  face: { kind, step },
  ...props
}: FaceProps & { face: Exclude<Face, { kind: 'page' }> }) {
  const { doneIn, text } = step;
  switch (kind) {
    case 'note':
      return <NoteFace start={doneIn && 'note' in doneIn ? doneIn.note.start : ''} {...props} />;
    case 'drawing':
      return <ItemFace itemId={props.place?.boardId ?? null} {...props} />;
    case 'item':
      return <ItemFace itemId={doneIn && 'itemId' in doneIn ? doneIn.itemId : null} {...props} />;
    case 'quiz':
      return <QuizFace text={text} {...props} />;
    case 'search':
      return (
        <div className="p-5">
          <p className="flex items-center gap-2 rounded-control border border-edge px-2.5 py-2 text-sm text-stone-950">
            <SearchIcon size={13} className="shrink-0 text-stone-500" />
            <bdi>{step.searchFor || text}</bdi>
          </p>
        </div>
      );
    case 'talk':
      return <ChatFace text={text} {...props} />;
    case 'away':
      return (
        <div className="p-5">
          <Words isSmall={props.isSmall}>{text}</Words>
        </div>
      );
  }
}

function Words({ children, isSmall }: { children: string; isSmall: boolean }) {
  return (
    <div dir="auto" className="font-reading text-lg leading-relaxed text-stone-950">
      {isSmall ? children : <RichMarkdown content={children} className="fairuz-prose-inherit" />}
    </div>
  );
}

/** The chat as it begins, on ink as it is no paper: what the tutor asks, and the room to answer it. */
function ChatFace({ text, part, place, isSmall }: FaceProps & { text: string }) {
  return (
    <div className="flex size-full flex-col p-4">
      <FairuzMark size={26} className="mb-3 block shrink-0" />
      <div
        dir="auto"
        className="work-said min-h-0 flex-1 overflow-hidden text-[1.0625rem] leading-normal font-medium"
      >
        {isSmall ? text : <RichMarkdown content={text} className="fairuz-prose-inherit" />}
      </div>
      {isOver(part, place) ? null : (
        <div className="mt-3 flex h-10 shrink-0 items-center justify-end rounded-sheet bg-tint px-3">
          <ArrowUpIcon size={16} />
        </div>
      )}
    </div>
  );
}

function NoteFace({ start, part, place, projectId, isSmall }: FaceProps & { start: string }) {
  const { notePages } = useNotePagesData(projectId);
  const note = notePages.find((n) => n.id === place?.noteId);
  const { detail } = useNotePageDetailData(isSmall ? undefined : note?.id);
  const text = (detail?.markdown ?? note?.excerpt ?? start).slice(0, MOST_TEXT);
  return (
    <div className="p-5">
      <p dir="auto" className="text-sm font-semibold text-stone-950">
        {note?.title ?? part.title}
      </p>
      <div dir="auto" className="mt-2 font-reading text-sm leading-relaxed text-stone-900">
        {isSmall ? text : <RichMarkdown content={text} className="fairuz-prose-inherit" />}
      </div>
    </div>
  );
}

/** What they draw in, or another item that the step is done in. */
function ItemFace({ itemId, part, projectId }: FaceProps & { itemId: string | null }) {
  const { items } = useOpenItemsData(projectId);
  const urlOf = useDrawingImageUrlBuilder();
  const board = items.find(({ id }) => id === itemId);
  const drawing = board?.imageDrawingId ? urlOf(board.imageDrawingId) : null;
  return (
    <div className="work-dots flex size-full flex-col p-5">
      <p dir="auto" className="text-sm font-semibold text-stone-950">
        {board ? itemDisplayTitle(board) : part.title}
      </p>
      {drawing ? (
        <img
          src={drawing}
          alt=""
          loading="lazy"
          draggable={false}
          className="work-drawing mt-2 min-h-0 w-full flex-1 object-contain object-top"
        />
      ) : null}
    </div>
  );
}

const NOT_MADE = [{ id: '1' }, { id: '2' }, { id: '3' }];

/** Its first question, or the shape of one until the tutor has made it. */
function QuizFace({ text, part, place, projectId, isSmall }: FaceProps & { text: string }) {
  const { artifacts } = useArtifactsData(projectId);
  const quiz = artifacts.find((a) => a.id === quizOfPart(part, place));
  const { artifact } = useArtifactDetailData(isSmall ? undefined : quiz?.id);
  const first = artifact?.primitive === 'assessment' ? artifact.payload.items[0] : undefined;
  const prompt = first?.prompt ?? text;
  const choices: { id: string; text?: string }[] = first?.choices.length ? first.choices : NOT_MADE;
  return (
    <div className="space-y-3 p-5 text-sm [--drawing-height:7rem]">
      <div dir="auto" className="font-medium text-stone-950">
        {isSmall ? (
          askedIn(prompt)
        ) : (
          <QuizText content={prompt} picturesStay className="fairuz-prose-inherit" />
        )}
      </div>
      {choices.map((choice) => (
        <div
          key={choice.id}
          className="flex min-h-9.5 items-center gap-2 rounded-control px-2.5 py-2"
        >
          <span
            className={`size-4 shrink-0 border-[1.5px] border-edge ${first && takesSeveral(first) ? 'rounded-[0.25rem]' : 'rounded-full'}`}
          />
          {choice.text ? (
            <QuizText
              content={choice.text}
              picturesStay
              className="fairuz-prose-inherit min-w-0 flex-1"
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
