import { ph } from '@lingui/core/macro';
import { paperOfPage, sheetOnPaper } from '../../lib/drawn/sheets.ts';
import type { ReaderDrawings } from '../../state/tutor-drawings.ts';
import { DrawingLayer } from '../drawn/drawing-layer.tsx';
import { useErasing } from '../drawn/use-erasing.ts';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Crop, NormalizedBBox, NotePage } from '@fairuz/contracts';
import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { edgeScroll, type PlacedPage } from '../../lib/page-layout.ts';
import { usePageNames } from '../../lib/page-names.ts';
import {
  covers,
  keepWordsWhole,
  lineStartAt,
  nearestWord,
  needsPicture,
  passagesAt,
  type Point,
  pressedOf,
  snapToInk,
  stripsOf,
  textOf,
  union,
  wordAt,
} from '../../lib/page-text.ts';
import type { GuidedInReader } from '../guided/guided-in-reader.ts';
import { besidePartEnd, linesOfEnd } from '../guided/part-end.ts';
import { PartEndMark } from '../guided/part-end-mark.tsx';
import { InkLayer } from '../ink/ink-layer.tsx';
import type { Pen } from '../ink/use-pen.ts';
import type { PageCrop, PendingSelection } from './capture.ts';
import {
  AreaCorners,
  AreaOutline,
  FoundText,
  type MarkTone,
  placed,
  StoneButtons,
  TextStrips,
  TutorMark,
} from './page-marks.tsx';
import type { FileInk } from '../../state/ink.ts';
import { SOURCE_SHOWN_MS } from '../../state/reader-focus.ts';
import type { PdfTextBox } from '../../lib/pdfium-browser.ts';
import type { ItemsInReader } from '../../state/items-about.ts';
import { inMarginFrom, ItemSign, MarginSign } from './margin-sign.tsx';
import { PdfCanvas } from './pdf-canvas.tsx';
import { stonesBefore, withStones } from './stones.ts';
import { useAskedLabel, useTutorMarkLabel } from './passage-labels.ts';
import type { LabelledLink, OpenPdf } from './use-pdf-document.ts';
import type { PageMatches } from './use-pdf-search.ts';

type Drag =
  | {
      kind: 'text';
      pointerId: number;
      start: Point;
      moved: boolean;
      anchor: number;
      focus: number;
      /** What `anchor` and `focus` count in. */
      words: readonly PdfTextBox[];
    }
  | { kind: 'area'; pointerId: number; start: Point; moved: boolean; end: Point };

/** A press moves this far, in CSS pixels, before it becomes a drag. */
const DRAG_START_PX = 4;
/** A finger held this long selects; until then it scrolls. */
const LONG_PRESS_MS = 450;
const SMALLEST_AREA_PX = 12;

interface PdfPageProps extends ItemsInReader {
  pdf: OpenPdf;
  pageNum: number;
  resourceId: string;
  viewport: RefObject<HTMLElement | null>;
  place: PlacedPage;
  anchors: PageCrop[];
  noteOf: (crop: Crop) => NotePage | null;
  /** Null for one that is not tinted. */
  toneOf: (crop: Crop) => MarkTone | null;
  openCropId: string | null;
  /** The one whose card is open, if any: the last one opened keeps its tint without. */
  cardCropId: string | null;
  /** This page's part of the selection that is waiting for an action. */
  pending: PendingSelection | null;
  /** Every drag draws an area, even over text. */
  forceArea: boolean;
  /** The passage the tutor is showing here, one box per line; empty without one. */
  passageBoxes: readonly NormalizedBBox[];
  /** A strip that lay over them is seen being lifted. */
  passageIsLifted: boolean;
  /** What the learner is to remember first. */
  coveredBoxes: readonly NormalizedBBox[];
  passageRequest: number;
  /** It is only shown for a moment. */
  passageFades: boolean;
  /** What the search found here. */
  found: PageMatches;
  /** When a part of something read together ends here. */
  guided: GuidedInReader | null;
  /** What the tutor drew on the file. */
  drawings: ReaderDrawings;
  /** What the learner drew on the file, and the pen. */
  ink: FileInk;
  pen: Pen;
  /** Fingers move the page while the pen is on. */
  onScroll: (dx: number, dy: number) => void;
  /** A press on the page: whatever was open or shown has done its job. */
  onPress: () => void;
  onSelect: (selection: PendingSelection) => void;
  onOpenAnchor: (crop: Crop) => void;
  onOpenNote: (crop: Crop) => void;
  /** The passage whose sign in the margin is under the pointer or in focus, or null. */
  onPointCrop: (cropId: string | null) => void;
  onOpenChat: (threadId: string) => void;
  /** `unseen`: the learner had no way to see where it leads. */
  onFollowLink: (link: LabelledLink, options?: { unseen?: boolean }) => void;
  /** The link under the pointer or in focus, or null once it no longer is. */
  onPointLink: (link: LabelledLink | null) => void;
  /** The bar that belongs to something on this page. */
  children?: ReactNode;
}

const boxFrom = (a: Point, b: Point): NormalizedBBox => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

const contains = (b: NormalizedBBox, p: Point) =>
  p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

/** Where a saved highlight or area lies: one box per line of text. */
export function linesOfCrop(crop: PageCrop): NormalizedBBox[] {
  const { bbox, boxes } = crop.spot;
  return boxes.length > 0 ? boxes : [bbox];
}

/** Whether the tutor needs a picture of a saved highlight, worked out as for a new selection. */
export function cropNeedsPicture(crop: PageCrop, pdf: OpenPdf): boolean {
  if (crop.captureKind === 'crop') return true;
  const lines = linesOfCrop(crop);
  const { words } = pdf.text(crop.pageNum);
  const size = pdf.sizes[crop.pageNum - 1];
  return needsPicture(
    words.filter(({ bbox }) => lines.some((line) => covers(line, bbox))),
    size ? size.height / size.width : 1,
  );
}

/** The tutor's mark where a part of something read together ends, beside the column of text. */
function PartEndOnPage({
  pdf,
  pageNum,
  guided,
}: {
  pdf: OpenPdf;
  pageNum: number;
  guided: GuidedInReader;
}) {
  const { words, lines } = pdf.text(pageNum);
  const last = linesOfEnd(guided.end).at(-1)!;
  const { rtl } = lineStartAt(words, lines, last);
  const { x, side } = besidePartEnd(
    lines.map(({ box }) => box),
    last,
    rtl,
  );
  return <PartEndMark guided={guided} x={x} y={last.y} height={last.height} side={side} />;
}

/** Where the sign of an item stands that is about a page as a whole. */
const TOP_OF_PAGE = 0.02;

const NO_LINKS: LabelledLink[] = [];

/**
 * One page of the reader. Where a drag starts decides what it does: on text it selects text in
 * reading order; on a figure, a margin or a scan it draws an area. The cursor says which. Holding
 * Alt, or the toolbar's area button, draws an area over text.
 */
export function PdfPage({
  pdf,
  pageNum,
  resourceId,
  viewport,
  place,
  anchors,
  noteOf,
  toneOf,
  openCropId,
  cardCropId,
  pending,
  forceArea,
  passageBoxes,
  passageIsLifted,
  coveredBoxes,
  passageRequest,
  passageFades,
  found,
  guided,
  itemsOnPages,
  onOpenItem,
  drawings,
  ink,
  pen,
  onScroll,
  onPress,
  onSelect,
  onOpenAnchor,
  onOpenNote,
  onPointCrop,
  onOpenChat,
  onFollowLink,
  onPointLink,
  children,
}: PdfPageProps) {
  const { t } = useLingui();
  const pages = usePageNames();
  const tutorMarkLabel = useTutorMarkLabel();
  const askedLabel = useAskedLabel();
  const surface = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<'text' | 'highlight' | null>(null);
  const [overLink, setOverLink] = useState<LabelledLink | null>(null);
  const [failed, setFailed] = useState(false);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const touchSelecting = useRef(false);

  function pointAt(clientX: number, clientY: number): Point {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    const share = (value: number) => Math.max(0, Math.min(1, value));
    return {
      x: share((clientX - rect.left) / rect.width),
      y: share((clientY - rect.top) / rect.height),
    };
  }

  const drawnHere = drawings.onPage(pageNum);
  const seenDrawings = useMemo(
    () =>
      drawnHere.map((drawing) => {
        const paper = paperOfPage(drawing);
        const at = { x: 0, y: 0, width: place.width };
        return { drawing, sheets: paper ? [sheetOnPaper(drawing, paper, at)] : [] };
      }),
    [drawnHere, place.width],
  );
  const { fading, erasable } = useErasing(seenDrawings);

  const marks = useMemo(
    () => anchors.map((crop) => ({ crop, boxes: linesOfCrop(crop) })),
    [anchors, pdf],
  );
  /** Those to be seen on the page: what was only asked about mostly has just its sign in the margin. */
  const tinted = marks.flatMap((mark) => {
    const tone = toneOf(mark.crop);
    return tone ? [{ ...mark, tone }] : [];
  });
  const anchorAt = (p: Point, cardId: string | null = null) =>
    pressedOf(
      passagesAt(tinted, p).map(({ crop }) => crop),
      cardId,
    );
  /** What had its card open when the press began, which closes it. */
  const cardAtPress = useRef<string | null>(null);
  // The tutor's marks last, over the learner's highlights, which they must not hide or be hidden by.
  const drawn = tinted.toSorted((a, b) => Number(a.crop.byTutor) - Number(b.crop.byTutor));
  const places = drawn.flatMap(({ crop, boxes }) => {
    if (!crop.byTutor) return [];
    const { words, lines } = pdf.text(pageNum);
    const at = boxes[0] ?? crop.spot.bbox;
    const isArea = crop.captureKind === 'crop';
    return { id: crop.id, crop, boxes, at, start: lineStartAt(words, lines, at), isArea };
  });
  const stones = withStones(places);
  const before = stonesBefore(stones);

  // After the page is there: a page flown past is gone before its links are looked for.
  const [links, setLinks] = useState(NO_LINKS);
  useEffect(() => {
    setLinks(NO_LINKS);
    const timer = window.setTimeout(() => setLinks(pdf.links(pageNum)));
    return () => window.clearTimeout(timer);
  }, [pdf, pageNum]);
  const linkAt = (p: Point) =>
    forceArea ? null : (links.find(({ boxes }) => boxes.some((box) => contains(box, p))) ?? null);
  const pointed = useRef(onPointLink);
  pointed.current = onPointLink;
  useEffect(() => {
    if (!overLink) return;
    pointed.current(overLink);
    return () => pointed.current(null);
  }, [overLink]);

  function startDrag(pointerId: number, start: Point, area: boolean) {
    const { words, lines } = pdf.text(pageNum);
    const anchor = area ? null : wordAt(words, lines, start);
    const base = { pointerId, start, moved: false };
    setDrag(
      anchor === null
        ? { ...base, kind: 'area', end: start }
        : { ...base, kind: 'text', anchor, focus: anchor, words },
    );
  }

  function dragTo(from: Drag, p: Point): Drag {
    const moved =
      from.moved ||
      Math.hypot((p.x - from.start.x) * place.width, (p.y - from.start.y) * place.height) >
        DRAG_START_PX;
    if (from.kind === 'area') return { ...from, moved, end: p };
    const { words, lines } = pdf.text(pageNum);
    // The page's text was read from its picture just now: the same places, counted anew.
    const isNew = words !== from.words;
    const anchor = isNew ? (nearestWord(words, lines, from.start) ?? 0) : from.anchor;
    const focus = nearestWord(words, lines, p) ?? (isNew ? anchor : from.focus);
    return { ...from, moved, anchor, focus, words };
  }

  function selectWords(a: number, b: number) {
    const { words } = pdf.text(pageNum);
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    const boxes = stripsOf(words, from, to);
    const [first, ...others] = boxes;
    if (!first) return;
    onSelect({
      pageNum,
      captureKind: 'text_highlight',
      spot: { in: 'page', bbox: others.reduce(union, first), boxes },
      extractedText: textOf(words, from, to),
      attachPng: needsPicture(words.slice(from, to + 1), place.height / place.width),
    });
  }

  function selectArea(rough: NormalizedBBox) {
    if (
      rough.width * place.width < SMALLEST_AREA_PX ||
      rough.height * place.height < SMALLEST_AREA_PX
    ) {
      return;
    }
    const { words } = pdf.text(pageNum);
    const bbox = keepWordsWhole(words, canvas.current ? snapToInk(canvas.current, rough) : rough);
    const inside = words.filter((word) => covers(bbox, word.bbox));
    onSelect({
      pageNum,
      captureKind: 'crop',
      // An area has only the one box.
      spot: { in: 'page', bbox, boxes: [] },
      extractedText:
        textOf(inside, 0, inside.length - 1) ||
        (pdf.isSeen(pageNum) ? '' : pdf.doc.extractBoundedText(pageNum, bbox)),
      attachPng: true,
    });
  }

  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    if (e.pointerType === 'touch' && !e.isPrimary) {
      // A second finger: this is a pinch, not a press.
      handlePointerCancel();
      return;
    }
    const start = pointAt(e.clientX, e.clientY);
    if (e.pointerType !== 'touch') {
      cardAtPress.current = cardCropId;
      onPress();
      e.currentTarget.setPointerCapture(e.pointerId);
      startDrag(e.pointerId, start, forceArea || e.altKey);
      return;
    }
    // A finger scrolls. Held still, it starts a selection instead.
    cancelPress();
    const { pointerId, clientX, clientY } = e;
    press.current = {
      x: clientX,
      y: clientY,
      timer: window.setTimeout(() => {
        press.current = null;
        touchSelecting.current = true;
        onPress();
        const { words, lines } = pdf.text(pageNum);
        const word = forceArea ? null : wordAt(words, lines, start);
        if (word !== null) selectWords(word, word);
        startDrag(pointerId, start, forceArea);
      }, LONG_PRESS_MS),
    };
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    // A pen selects like a mouse. It hovers before it lands, in time to stop it from scrolling.
    if (surface.current) surface.current.style.touchAction = e.pointerType === 'pen' ? 'none' : '';
    lastMove.current = { x: e.clientX, y: e.clientY };
    const p = pointAt(e.clientX, e.clientY);
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) {
      cancelPress();
    }
    const { words, lines } = pdf.text(pageNum);
    if (!drag) {
      setOverLink(linkAt(p));
      const anchor = anchorAt(p);
      if (anchor) setOver('highlight');
      else setOver(wordAt(words, lines, p) === null ? null : 'text');
      return;
    }
    if (e.pointerId === drag.pointerId) setDrag(dragTo(drag, p));
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    if (press.current) {
      // A tap.
      cancelPress();
      onPress();
      const spot = pointAt(e.clientX, e.clientY);
      const link = linkAt(spot);
      const tapped = anchorAt(spot, cardCropId);
      if (link) onFollowLink(link, { unseen: true });
      else if (tapped) onOpenAnchor(tapped);
      return;
    }
    touchSelecting.current = false;
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDrag(null);
    // A quick drag ends further on than the last move that was drawn.
    const done = dragTo(drag, pointAt(e.clientX, e.clientY));
    if (!done.moved) {
      if (e.pointerType === 'touch') return;
      // Dragging selects a link's text; a click follows it, even inside a highlight.
      const link = linkAt(done.start);
      const clicked = anchorAt(done.start, cardAtPress.current);
      if (link) onFollowLink(link);
      else if (clicked) onOpenAnchor(clicked);
    } else if (done.kind === 'text') {
      selectWords(done.anchor, done.focus);
    } else {
      selectArea(boxFrom(done.start, done.end));
    }
  }

  function handlePointerCancel() {
    cancelPress();
    touchSelecting.current = false;
    setDrag(null);
  }

  // A drag held at the edge of the view scrolls it. The selection stays on its page, so it stops
  // where the page does.
  const lastMove = useRef({ x: 0, y: 0 });
  const pulling = drag?.moved ?? false;
  const pull = useRef(() => {});
  pull.current = () => {
    const view = viewport.current;
    const paper = surface.current?.getBoundingClientRect();
    if (!view || !paper) return;
    const { x, y } = lastMove.current;
    const rect = view.getBoundingClientRect();
    const right = rect.left + view.clientWidth;
    const bottom = rect.top + view.clientHeight;
    /** No further than the end of the page. */
    const upTo = (by: number, before: number, after: number) =>
      by < 0 ? Math.max(by, Math.min(0, before)) : Math.min(by, Math.max(0, after));
    const dx = upTo(edgeScroll(x, rect.left, right), paper.left - rect.left, paper.right - right);
    const dy = upTo(edgeScroll(y, rect.top, bottom), paper.top - rect.top, paper.bottom - bottom);
    if (dx === 0 && dy === 0) return;
    view.scrollBy(dx, dy);
    setDrag((from) => from && dragTo(from, pointAt(x, y)));
  };
  useEffect(() => {
    if (!pulling) return;
    let frame = requestAnimationFrame(function step() {
      pull.current();
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [pulling]);

  // Escape gives up a drag, and only that: what else it closes stays open.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      touchSelecting.current = false;
      setDrag(null);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [dragging]);

  // Once a finger is selecting, moving it must not scroll. React's touch listeners are passive.
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const hold = (e: TouchEvent) => {
      if (touchSelecting.current) e.preventDefault();
    };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => {
      el.removeEventListener('touchmove', hold);
      if (press.current) window.clearTimeout(press.current.timer);
    };
  }, []);

  const live: { area: boolean; boxes: NormalizedBBox[] } | null = drag?.moved
    ? drag.kind === 'area'
      ? { area: true, boxes: [boxFrom(drag.start, drag.end)] }
      : {
          area: false,
          boxes: stripsOf(
            drag.words,
            Math.min(drag.anchor, drag.focus),
            Math.max(drag.anchor, drag.focus),
          ),
        }
    : pending && !drag
      ? pending.captureKind === 'crop'
        ? { area: true, boxes: [pending.spot.bbox] }
        : { area: false, boxes: pending.spot.boxes }
      : null;

  const inMargin = inMarginFrom(place.height, [
    ...marks.flatMap(({ crop, boxes }) => {
      const note = noteOf(crop)?.excerpt.trim() ?? '';
      // What is said about one with a note of the tutor's is in that note, which its words open.
      return note || (crop.threadId && !crop.marginNote)
        ? [{ id: crop.id, crop, note, y: boxes[0]?.y ?? crop.spot.bbox.y }]
        : [];
    }),
    ...itemsOnPages
      .filter(({ page }) => page === pageNum)
      .map((about) => {
        const { spot } = about;
        const y = spot?.in === 'page' ? (spot.boxes[0] ?? spot.bbox).y : TOP_OF_PAGE;
        return { id: about.id, about, y };
      }),
  ]);

  const cursor = drag
    ? drag.kind === 'area'
      ? 'cursor-crosshair'
      : 'cursor-text'
    : (overLink || over === 'highlight') && !forceArea
      ? 'cursor-pointer'
      : over === 'text' && !forceArea
        ? 'cursor-text'
        : 'cursor-crosshair';

  return (
    <section
      data-page={pageNum}
      aria-label={t`Page ${ph({ page: pages.name(resourceId, pageNum) })}`}
      style={{ top: place.top, left: place.left, width: place.width, height: place.height }}
      // What is open on a page can hang over the next one.
      className={`absolute bg-white shadow-sm ring-1 ring-stone-950/5 ${children ? 'z-10' : ''}`}
    >
      <PdfCanvas
        pdf={pdf}
        page={pageNum}
        width={place.width}
        canvasRef={canvas}
        viewport={viewport}
        onDrawn={(ok) => setFailed(!ok)}
      />
      {failed ? (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-sm text-red-700">
          <Trans>Failed to render this page</Trans>
        </p>
      ) : null}

      <div className="pointer-events-none absolute inset-0">
        {drawn.map(({ crop, boxes, tone }) => {
          if (crop.byTutor) return null;
          return crop.captureKind === 'crop' ? (
            <AreaCorners key={crop.id} box={crop.spot.bbox} tone={tone} />
          ) : (
            <TextStrips key={crop.id} boxes={boxes} tone={tone} />
          );
        })}
        {places.map(({ id, crop, boxes, start }) => (
          <TutorMark
            key={id}
            createdAt={crop.createdAt}
            area={crop.captureKind === 'crop' ? crop.spot.bbox : null}
            boxes={boxes}
            start={start}
            before={before.get(id)}
            open={id === openCropId}
          />
        ))}
        {/* Clicks go through to the page, so that text under a highlight can still be selected;
            these are for the keyboard and screen readers. */}
        {anchors.map((anchor) => {
          const text = anchor.extractedText.slice(0, 80);
          return (
            <button
              key={anchor.id}
              type="button"
              aria-label={
                anchor.byTutor
                  ? tutorMarkLabel(text, anchor)
                  : !text
                    ? t`Area of page ${ph({ page: pages.name(resourceId, pageNum) })}`
                    : anchor.onlyAsked
                      ? askedLabel(text)
                      : anchor.captureKind === 'crop'
                        ? t({
                            message: `Area: ${ph({ text })}`,
                            comment:
                              'Screen-reader label of a selected area; the text is from the PDF',
                          })
                        : t({
                            message: `Highlight: ${ph({ text })}`,
                            comment: 'Screen-reader label of a highlight; the text is from the PDF',
                          })
              }
              aria-expanded={openCropId === anchor.id}
              onClick={() => onOpenAnchor(anchor)}
              style={placed(anchor.spot.bbox)}
              className="absolute rounded-xs outline-offset-4 outline-[#017e99]"
            />
          );
        })}

        {/* The passage the tutor is showing: underlined, unlike the learner's highlights */}
        {passageBoxes.map((box, i) => (
          <div
            key={`${passageRequest}-${i}`}
            aria-hidden
            data-tutor-passage
            style={{
              ...placed(box),
              ...(passageFades ? { animationDuration: `${SOURCE_SHOWN_MS}ms` } : {}),
            }}
            className={`fairuz-passage ${passageFades ? 'fairuz-passage-brief' : ''}`}
          />
        ))}
        {[...coveredBoxes, ...(passageIsLifted ? passageBoxes : [])].map((box, i) => (
          <div
            key={i < coveredBoxes.length ? `strip-${i}` : `${passageRequest}-strip-${i}`}
            aria-hidden
            data-lifted={i >= coveredBoxes.length || undefined}
            style={placed(box)}
            className="fairuz-strip"
          />
        ))}

        {found.boxes.map((boxes, i) => (
          <FoundText key={i} boxes={boxes} current={i === found.current} />
        ))}

        {/* As with highlights: clicks go through to the page, these are for the keyboard. */}
        {links.map((link, i) => {
          const [first] = link.boxes;
          if (!first) return null;
          const place =
            'url' in link.target
              ? link.target.url
              : t`Go to page ${ph({ page: pages.name(resourceId, link.target.page) })}`;
          return (
            <button
              key={i}
              type="button"
              role="link"
              data-link
              aria-label={link.text || place}
              aria-description={link.text ? place : undefined}
              onClick={() => onFollowLink(link)}
              onFocus={() => onPointLink(link)}
              onBlur={() => onPointLink(null)}
              style={placed(first)}
              className="absolute rounded-xs outline-offset-2 outline-[#017e99]"
            />
          );
        })}
        {overLink && !drag
          ? overLink.boxes.map((box, i) => (
              <div
                key={i}
                style={placed(box)}
                className="absolute -mb-0.5 box-content border-b-2 border-[#017e99]"
              />
            ))
          : null}

        {live ? (
          <div data-selection={live.area ? 'area' : 'text'}>
            {!live.area ? (
              <TextStrips boxes={live.boxes} tone="pending" />
            ) : drag ? (
              live.boxes.map((box, i) => <AreaOutline key={i} box={box} />)
            ) : (
              live.boxes.map((box, i) => <AreaCorners key={i} box={box} tone="pending" />)
            )}
          </div>
        ) : null}
      </div>

      <div
        ref={surface}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          setOver(null);
          setOverLink(null);
          // The next to land may be a finger, which scrolls.
          if (surface.current) surface.current.style.touchAction = '';
        }}
        onContextMenu={(e) => {
          // The long press that selects is also the system's right click.
          if (touchSelecting.current || press.current) e.preventDefault();
        }}
        onDoubleClick={(e) => {
          const { words, lines } = pdf.text(pageNum);
          const word = wordAt(words, lines, pointAt(e.clientX, e.clientY));
          if (word !== null && !anchorAt(pointAt(e.clientX, e.clientY))) selectWords(word, word);
        }}
        className={`absolute inset-0 touch-pan-x touch-pan-y select-none ${cursor}`}
      />

      {/* The stone of a note of the tutor's opens it, like its passage does. */}
      <StoneButtons
        stones={stones
          .filter(({ crop }) => crop.marginNote && crop.pageNum === pageNum)
          .map((stone) => ({ ...stone, before: before.get(stone.id) }))}
        openId={openCropId}
        onOpen={({ crop }) => onOpenAnchor(crop)}
      />
      {guided ? <PartEndOnPage pdf={pdf} pageNum={pageNum} guided={guided} /> : null}

      {inMargin.map((sign) =>
        'about' in sign ? (
          <ItemSign key={sign.id} about={sign.about} top={sign.top} onOpen={onOpenItem} />
        ) : (
          <MarginSign
            key={sign.id}
            crop={sign.crop}
            note={sign.note}
            top={sign.top}
            isOpen={sign.id === openCropId}
            onPoint={onPointCrop}
            onOpenNote={onOpenNote}
            onOpenChat={onOpenChat}
          />
        ),
      )}

      <DrawingLayer seen={seenDrawings} playing={drawings.playing} fading={fading} />
      <InkLayer
        pageNum={pageNum}
        ink={ink}
        pen={pen}
        width={place.width}
        height={place.height}
        onScroll={onScroll}
        onPress={onPress}
        drawn={erasable}
      />

      {children}
    </section>
  );
}
