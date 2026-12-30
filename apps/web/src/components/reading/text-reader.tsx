import { Trans } from '@lingui/react/macro';
import type { TutorDrawing } from '@fairuz/contracts';
import { partsOfDrawing, placeOfDrawing } from '../../lib/drawn/sheets.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { DrawingStatus } from '../drawn/drawing-status.tsx';
import { DrawnInPart } from '../drawn/drawn-in-part.tsx';
import { useDrawingRows } from '../drawn/use-drawing-rows.tsx';
import {
  BROWSER_SIZE,
  type Crop,
  decoded,
  type PartEnd,
  placeAt,
  pointOf,
  type ReadingPart,
  type ReadingText,
  startOfPlace,
  type TextPlace,
  type TextPoint,
  type TextStart,
  compareStarts,
  lastStartBefore,
  tableWidth,
} from '@fairuz/contracts';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LONGEST_SELECTED } from '../../lib/find-on-screen.ts';
import { needsCheck } from '../../lib/link-check.ts';
import { useDensity } from '../../lib/use-density.ts';
import { pageName, usePageNames } from '../../lib/page-names.ts';
import { headHeight, sheetAt } from '../../lib/tables.ts';
import { isUnder, type Mark, tintText } from '../../lib/text-marks.ts';
import { pressedOf } from '../../lib/page-text.ts';
import { passageAt } from '../../plugins/items/place-on-page.ts';
import type { Passage } from '../../plugins/plugin.ts';
import { isNoteSign, noteAt } from '../../lib/text-notes.ts';
import { pageWidth, USUAL_TEXT } from '../../lib/text-style.ts';
import { useReadingPreferences } from '../../state/reading-preferences.ts';
import { readingPartQueryOptions } from '../../state/query-options.ts';
import type { PartStart } from '../../state/reader-focus.ts';
import { useReadPast } from '../guided/guided-in-reader.ts';
import { TutorNoteCard } from '../guided/tutor-note-card.tsx';
import { ReaderTip } from '../onboarding/reader-tip.tsx';
import { ActionBar } from '../pdf/action-bar.tsx';
import { captureAgain, isInText, type TextCrop, type TextSelection } from '../pdf/capture.ts';
import { FindBar } from '../pdf/find-bar.tsx';
import { DrawingsAside, LargerWithoutDrawings } from '../ink/drawings-aside.tsx';
import { DrawnPageRow } from '../ink/drawn-page-row.tsx';
import { ChapterInk } from '../ink/chapter-ink.tsx';
import { InkLayer } from '../ink/ink-layer.tsx';
import { PenTools } from '../ink/pen-tools.tsx';
import { UnsavedInk } from '../ink/unsaved-ink.tsx';
import { useDrawingsAside } from '../ink/use-drawings-aside.ts';
import { useInkOfParts } from '../ink/use-ink-of-parts.ts';
import { useReaderPen } from '../ink/use-reader-pen.ts';
import { HighlightList } from '../pdf/highlight-list.tsx';
import { LinkCard, PointedLink } from '../pdf/link-card.tsx';
import type { ReaderProps } from '../pdf/pdf-reader.tsx';
import { PassageStatus, ReaderFrame } from '../pdf/reader-frame.tsx';
import { Outline, ReaderPanel } from '../pdf/reader-panel.tsx';
import { DrawButton, ReaderToolbar } from '../pdf/reader-toolbar.tsx';
import { useFindShortcut } from '../pdf/use-find-shortcut.ts';
import { useHighlightInUse } from '../pdf/use-highlight-in-use.ts';
import { useReaderPanel } from '../pdf/use-reader-panel.ts';
import { useWayBack } from '../pdf/use-way-back.ts';
import { type FrameHandlers, listenToFrame, zoomWithWheel } from './frame-events.ts';
import { NoteCard } from './note-card.tsx';
import { type EndInPart, type ItemInPart, PartOverlay } from './part-overlay.tsx';
import { MoreRows, TableHead } from './table-head.tsx';
import { TextControls } from './text-controls.tsx';
import { PAGE_GAP, TextFrame } from './text-frame.tsx';
import { type HeldPlace, type OpenPart, useTextColumn } from './use-text-column.ts';
import { useTextSearch } from './use-text-search.ts';
import { useTextTheme } from './use-text-theme.ts';
import { Opening } from '../ui/opening.tsx';

/** Where the learner stopped is written down this long after they did. */
const KEEP_DELAY_MS = 500;
/** Height of a character, on average, for a column 750 pixels wide and text of 18 pixels. */
const usualHeight = (size: number) => (size * size) / 900;

/** How far an arrow key moves a table that is wider than the view. */
const ARROW_STEP = 120;
const isWider = (view: HTMLElement | null) => view !== null && view.scrollWidth > view.clientWidth;

const NO_CROPS: readonly TextCrop[] = [];
const NO_PRINTED: readonly (TextPoint & { label: string })[] = [];
const NO_DRAWINGS: readonly TutorDrawing[] = [];
const NO_ITEMS: readonly ItemInPart[] = [];

/** What the end of a part is in: the text up to a letter, or a page, from its start to the next. */
function endInPart({ pageNum, spot }: PartEnd, { pageStarts }: ReadingText): EndInPart | null {
  if (spot?.in === 'text') return { part: spot.part, letter: spot.end - 1 };
  const [from, to] = [pageStarts[pageNum - 1], pageStarts[pageNum]];
  return from ? { part: from.part, from, to: to?.part === from.part ? to : null } : null;
}

type Spot = HeldPlace & { page: number };
/** What a link opened beside itself. */
type Beside = { place: TextPlace } & (
  | { kind: 'address'; url: string }
  | { kind: 'note'; content: ReadingPart; target: TextStart }
);

/** Where a part lies in what scrolls. */
function PartPlace({
  className,
  top,
  height,
  width,
  table,
  children,
}: {
  className: string;
  top: number;
  height: number;
  /** As wide as the view, if left out. */
  width: number | undefined;
  /**
   * For a page of a table: how wide it is, how far one can scroll to the side now, and the view. One
   * that fits into the view stays there, however far a wider table beside it was scrolled.
   */
  table: { wide: number; extent: number; view: number } | undefined;
  children: ReactNode;
}) {
  const place = `absolute inset-x-0 ${className}`;
  if (!table) {
    return (
      <div className={place} style={{ top, height, width }}>
        {children}
      </div>
    );
  }
  const { wide, extent, view } = table;
  return (
    // Without its end, one that is not in sight would let the others be scrolled into nothing.
    <div className={`${place} overflow-x-clip`} style={{ top, height, width: extent }}>
      <div
        className={`h-full ${wide > view ? 'relative' : 'sticky left-0'}`}
        style={{ width: wide }}
      >
        {children}
      </div>
    </div>
  );
}

export interface TextReaderProps extends ReaderProps {
  text: ReadingText;
  /** Where the server is. */
  httpUrl: string;
  onSelectionChange: (selection: TextSelection | null) => void;
}

/**
 * The text of a file as one column that fits the window. It has the toolbar, the side panel
 * and all that a highlight can do in common with a PDF; where a passage is, it knows by the letters,
 * so a highlight made at one text size is the same at any other.
 */
export function TextReader({
  resource,
  text,
  httpUrl,
  pageNum,
  onPageChange,
  onVisiblePages,
  crops,
  activeThreadId,
  waiting,
  onCapture,
  actions,
  chatTitleOf,
  attachedNoteByCropId,
  renderNote,
  onSelectionChange,
  passageIsSearch,
  covered,
  passageSpots,
  passageRequest,
  drawings: ofTutor,
  onEndPassage,
  guided,
  partStart,
  onAtPart,
  itemsOnPages,
  onOpenItem,
}: TextReaderProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const panel = useReaderPanel(root);
  const { narrow } = panel;
  const queryClient = useQueryClient();
  const pages = usePageNames();

  const settings = useReadingPreferences((s) => s.text);
  const setText = useReadingPreferences((s) => s.setText);
  const stepSize = useReadingPreferences((s) => s.stepSize);
  const keep = useReadingPreferences((s) => s.keep);
  const [left] = useState(() => useReadingPreferences.getState().files[resource.id]?.left ?? null);
  const theme = useTextTheme();
  const [ratio, setRatio] = useState<number | null>(null);
  const density = useDensity();

  // Where the learner stops.
  const leaving = useRef<{ timer: number; save: () => void } | null>(null);
  const onMove = useCallback(
    (place: TextStart & { page: number }) => {
      window.clearTimeout(leaving.current?.timer);
      const save = () => {
        leaving.current = null;
        keep(resource.id, { left: place });
      };
      leaving.current = { timer: window.setTimeout(save, KEEP_DELAY_MS), save };
    },
    [keep, resource.id],
  );
  useEffect(() => {
    const save = () => {
      window.clearTimeout(leaving.current?.timer);
      leaving.current?.save();
    };
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, []);

  const column = useTextColumn({
    resourceId: resource.id,
    text,
    left,
    pageNum,
    onPageChange,
    look: settings,
    usual: usualHeight(settings.size),
    pageWidthIn: (view) => pageWidth(settings, view),
    coveredAbove: ({ part, at }) => {
      const sheet = sheetAt(text, part);
      return sheet && (part > sheet.part || at > 0) ? headHeight(sheet, settings.size) : 0;
    },
    onMove,
  });
  const { viewport, openParts, visible, page, reveal, pageOf } = column;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another one when words may have moved
  const laid = useMemo(() => ({}), [column.column, openParts]);
  /** A part with nothing in it has no page, and so none to draw on. */
  const hasPage = useMemo(() => new Set(text.pageStarts.map(({ part }) => part)), [text]);
  const { first, last } = column.near;
  const near = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const parts = useQueries({ queries: near.map((part) => readingPartQueryOptions(text, part)) });
  const failed = parts.some((part) => part.isError);
  const files = new URL(`${text.root}files/`, httpUrl).href;

  const revealCrop = useCallback(
    (crop: Crop, history?: { replace?: boolean }) => {
      if (isInText(crop)) reveal(crop.spot, history);
    },
    [reveal],
  );
  const inUse = useHighlightInUse<TextSelection>({
    crops,
    activeThreadId,
    waiting,
    onCapture,
    actions,
    attachedNoteByCropId,
    pageNum,
    onPageChange,
    viewport,
    panel,
    ready: true,
    // Formulas and tables go as they are written.
    needsPicture: (crop) => crop.captureKind === 'crop' || crop.imagePath !== null,
    again: (crop) => captureAgain(crop),
    reveal: revealCrop,
  });
  const { noteOf, toneOf, pending, setPending, open, setOpen, openBar } = inUse;
  const anchors = useMemo(() => inUse.anchors.filter(isInText), [inUse.anchors]);
  const barCrop = inUse.barCrop && isInText(inUse.barCrop) ? inUse.barCrop : undefined;
  const cropsByPart = useMemo(() => {
    const map = new Map<number, TextCrop[]>();
    for (const crop of anchors) {
      const { part } = crop.spot;
      map.set(part, [...(map.get(part) ?? []), crop]);
    }
    return map;
  }, [anchors]);
  const printedByPart = useMemo(() => {
    const map = new Map<number, ReadingText['printedPages']>();
    for (const page of text.printedPages) {
      map.set(page.part, [...(map.get(page.part) ?? []), page]);
    }
    return map;
  }, [text]);

  const itemsByPart = useMemo(() => {
    const map = new Map<number, ItemInPart[]>();
    for (const about of itemsOnPages) {
      const { page, spot } = about;
      const at = spot?.in === 'text' ? spot : text.pageStarts[page - 1];
      if (at) map.set(at.part, [...(map.get(at.part) ?? []), { about, at }]);
    }
    return map;
  }, [itemsOnPages, text]);

  // What the tutor or a search from elsewhere shows.
  const passagePlaces = useMemo(
    () => passageSpots.filter((spot) => spot.in === 'text'),
    [passageSpots],
  );
  useEffect(() => {
    const [place] = passagePlaces;
    if (place) reveal(place);
  }, [passagePlaces, passageRequest, reveal]);

  const { newest: shownDrawing, playing } = ofTutor;
  const latestDrawing = useRef(shownDrawing);
  latestDrawing.current = shownDrawing;
  const shownId = shownDrawing?.id;
  const drawingRequest = shownId && playing.get(shownId);
  useEffect(() => {
    const place = shownId && latestDrawing.current && placeOfDrawing(latestDrawing.current, text);
    if (place) reveal(place);
  }, [shownId, drawingRequest, reveal, text]);
  const drawnParts = useMemo(() => {
    const parts = new Map<number, TutorDrawing[]>();
    for (const drawing of ofTutor.seen) {
      for (const part of partsOfDrawing(drawing, text)) {
        parts.set(part, [...(parts.get(part) ?? []), drawing]);
      }
    }
    return parts;
  }, [ofTutor.seen, text]);

  // Something read together.
  /** After the last letter of a part, or where the page after it begins. */
  const endOf = ({ pageNum: on, spot }: PartEnd): TextStart | null =>
    spot?.in === 'text' ? { part: spot.part, at: spot.end } : (text.pageStarts[on] ?? null);
  const end = guided?.end;
  const partEnd = useMemo(() => end && endInPart(end, text), [end, text]);
  const lookPast = useReadPast(guided, {
    isByHand: column.isByHand,
    isPast: (end) => {
      const place = endOf(end);
      return place && column.isPast(place);
    },
  });
  const goToPart = useEffectEvent(({ page: from, after }: PartStart) => {
    dismiss();
    trip.current = null;
    if (after?.spot?.in === 'text') {
      column.goTo({ part: after.spot.part, at: after.spot.end }, {});
    } else goToPage(from);
    onAtPart();
  });
  useEffect(() => {
    if (partStart) goToPart(partStart);
  }, [partStart]);

  const back = useWayBack<Spot>(
    visible && ((spot) => spot.page >= visible.first && spot.page <= visible.last),
  );
  const [beside, setBeside] = useState<Beside | null>(null);
  /** The link under the pointer or in focus. */
  const [pointed, setPointed] = useState<{ url: string } | { page: number } | null>(null);

  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const findInput = useRef<HTMLInputElement | null>(null);
  /** Where the learner was before a match moved the view, until they move it themselves. */
  const trip = useRef<{ from: Spot; start: TextStart; left: boolean } | null>(null);
  const search = useTextSearch({
    resourceId: resource.id,
    text,
    query: finding ? query : '',
    startAt: () => trip.current?.start ?? column.spot(),
    onShow: (place, stepped) => {
      const from = column.spot();
      const now = (trip.current ??= { from, start: from, left: false });
      const start = { part: place.part, at: place.start };
      // Back returns to where the learner was, not through every match.
      const goesAway = !now.left && pageOf(start) !== now.from.page;
      if (goesAway) leave(now.from);
      now.left ||= goesAway;
      if (stepped) now.start = start;
      reveal(place, goesAway ? {} : { replace: true });
    },
  });
  /** To another place, with a way back to this one, which takes the room of other messages. */
  function leave(from: Spot | null) {
    back.leave(from);
    drawings.ask(null);
  }
  function goToPage(next: number, options?: { replace?: boolean }) {
    trip.current = null;
    column.goToPage(next, options);
  }
  function goTo(start: TextStart) {
    trip.current = null;
    column.goTo(start, {});
  }
  function turnTo(next: number) {
    trip.current = null;
    column.turnToPage(next);
  }
  function onUserScroll() {
    trip.current = null;
    column.onUserScroll();
  }
  function dismiss() {
    inUse.dismiss();
    setBeside(null);
  }
  const {
    ink,
    pen,
    toggle: togglePen,
  } = useReaderPen(resource.id, {
    onTurnOn: () => {
      dismiss();
      setPending(null);
      if (finding) closeFind();
      // They are what the pen draws beside.
      drawings.showAll();
    },
    // Pages are white in both themes, and a file has mostly one or the other.
    onDark: theme.dark && !text.parts[column.reading.part]?.page,
    onDrawings: (ids, to) => void ofTutor.change(ids, to).catch(() => {}),
  });
  const { showItem } = useReaderFocus.getState();
  const drawingRows = useDrawingRows(resource.id, ofTutor, {
    onShow: ({ id, pageNum: n }) =>
      showItem({ kind: 'pdf', id: resource.id, page: n, drawing: id }),
    setNotice: inUse.setNotice,
    removeMarks: inUse.removeMarks,
  });
  const inkOf = useInkOfParts(ink, text);
  const drawings = useDrawingsAside({
    inkOf,
    reading: column.reading.part,
    seen: column.seen,
    scaleOf: (part) => openParts.get(part)?.scale,
    size: settings.size,
    width: column.view.width,
  });
  /** How wide a part is shown: as the view, but for a table, which scrolls to the side. */
  function wideOf(part: number): number {
    const sheet = sheetAt(text, part);
    if (!sheet) return column.view.width;
    // One that was drawn in keeps the width it had, at the size of its letters now.
    const { layout } = drawings.shownOf(part).kept ?? {};
    const kept = layout ? Math.round((layout.width * settings.size) / layout.size) : 0;
    return Math.max(column.view.width, tableWidth(sheet, settings.size), kept);
  }
  const isTable = text.sheets.length > 0;
  /** How far one can scroll to the side: as far as the tables in sight go. */
  const extent = isTable
    ? Math.max(...Array.from({ length: last - first + 1 }, (_, i) => first + i).map(wideIfSeen))
    : 0;
  function wideIfSeen(part: number): number {
    const isSeen = part >= column.seen.first && part <= column.seen.last;
    return isSeen ? wideOf(part) : column.view.width;
  }
  function readWithoutDrawings() {
    pen.putAway();
    drawings.putAside();
    backToText();
  }
  function showDrawings() {
    drawings.show();
    backToText();
  }
  /** The button that was pressed is gone. */
  function backToText() {
    viewport.current?.focus({ preventScroll: true });
  }
  function onStep(direction: 1 | -1) {
    stepSize(direction);
    drawings.ask(direction);
  }
  const stepNow = useEffectEvent(onStep);
  const flowing = useMemo(
    () => ({ ...settings, ratio: ratio ?? 1, windowHeight: column.view.height, density }),
    [settings, ratio, column.view.height, density],
  );
  function openFind() {
    pen.putAway();
    if (!finding) trip.current = null;
    const selected = pending?.extractedText ?? '';
    if (selected && selected.length <= LONGEST_SELECTED) setQuery(selected);
    setFinding(true);
    // Already open: start over.
    findInput.current?.focus();
    findInput.current?.select();
  }
  function closeFind() {
    setFinding(false);
    trip.current = null;
    // Kept, the old words would move the learner to a match as soon as search opens again.
    setQuery('');
    viewport.current?.focus({ preventScroll: true });
  }
  useFindShortcut(root, openFind);

  const latestDismiss = useEffectEvent(dismiss);
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) latestDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Ready for PageDown and the arrow keys as soon as it opens, unless the learner is elsewhere.
  useEffect(() => {
    if (document.activeElement === document.body) viewport.current?.focus({ preventScroll: true });
  }, [viewport]);
  useEffect(() => {
    if (visible) onVisiblePages(visible);
  }, [visible, onVisiblePages]);

  // The tutor hears about a selection only while the learner can see it.
  const isSeen =
    pending !== null &&
    visible !== null &&
    pending.pageNum >= visible.first &&
    pending.pageNum <= visible.last;
  const seen = isSeen ? pending : null;
  useEffect(() => onSelectionChange(seen), [seen, onSelectionChange]);
  useEffect(() => () => onSelectionChange(null), [onSelectionChange]);

  function openAddress(url: string) {
    setBeside(null);
    // The desktop shell hands it to the system's browser.
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  /** Where a link of a part leads: a web address, or a place in the text. */
  function targetOf(
    part: number,
    link: Element,
  ): { url: string } | (TextStart & { id: string }) | null {
    const address = link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '';
    const place = address.startsWith('#')
      ? { source: part, id: decoded(address.slice(1)) }
      : placeAt(address);
    if (place) {
      const known = text.parts[place.source];
      if (!known) return null;
      const id = place.id ?? '';
      return { part: place.source, ...pointOf(known.ids, id), id };
    }
    return URL.canParse(address) ? { url: address } : null;
  }

  /** The note a link leads to, to be shown beside it. */
  async function noteOfLink(target: TextStart & { id: string }) {
    if (!target.id) return null;
    const content = await queryClient.query(readingPartQueryOptions(text, target.part));
    const parsed =
      openParts.get(target.part)?.document ??
      new DOMParser().parseFromString(content.body, 'text/html');
    const at = parsed.getElementById(target.id);
    const note = at && noteAt(at);
    if (!note) return null;
    const body = parsed.body.cloneNode() as HTMLElement;
    body.append(note.cloneNode(true));
    // Its place on a page of a fixed size is none beside the sign.
    return { ...content, page: null, body: body.outerHTML };
  }

  function follow(target: TextStart) {
    const from = column.spot();
    dismiss();
    leave(from.page === pageOf(target) ? null : from);
    goTo(target);
  }

  function followLink(openPart: OpenPart, link: Element) {
    const target = targetOf(openPart.part, link);
    if (!target) return;
    const { document: page, index, scale } = openPart;
    const around = page.createRange();
    around.selectNode(link);
    const place = { part: openPart.part, ...index.passageOf(around) };
    if ('url' in target) {
      // A picture in a link sticks out of the link's own box.
      const boxes = [link, ...link.querySelectorAll('img, svg')].map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          x: 0,
          y: 0,
          width: (width * scale) / column.view.width,
          height: (height * scale) / column.view.height,
        };
      });
      dismiss();
      if (needsCheck(target.url, link.textContent ?? '', boxes)) {
        setBeside({ kind: 'address', place, url: target.url });
      } else openAddress(target.url);
      return;
    }
    if (!isNoteSign(link)) {
      follow(target);
      return;
    }
    void noteOfLink(target)
      .catch(() => null)
      .then((content) => {
        if (!content) follow(target);
        else {
          dismiss();
          setBeside({ kind: 'note', place, content, target });
        }
      });
  }

  /** The tinted passage at a point of a part, or the next one there when a press began on its card. */
  function cropAt({ part, document: page, index }: OpenPart, { x, y }: { x: number; y: number }) {
    const crops = cropsByPart.get(part);
    const caret = crops && page.caretPositionFromPoint(x, y);
    if (!caret) return undefined;
    const at = index.placeOf(caret.offsetNode, caret.offset);
    // The shortest of several first.
    const there = crops
      .filter((crop) => {
        const { spot } = crop;
        if (at < spot.start - 1 || at > spot.end + 1 || !toneOf(crop)) return false;
        const range = spot.end > spot.start ? index.rangeOf(spot) : null;
        return range !== null && isUnder(range, x, y);
      })
      .toReversed()
      .toSorted((a, b) => a.spot.end - a.spot.start - (b.spot.end - b.spot.start));
    return pressedOf(there, cardAtPress.current);
  }

  function select(
    place: TextPlace,
    selected: Pick<TextSelection, 'captureKind' | 'extractedText'>,
  ) {
    // The same passage again is the highlight that is already there.
    const same = cropsByPart
      .get(place.part)
      ?.find(
        (crop) =>
          inUse.stands(crop) &&
          crop.captureKind === selected.captureKind &&
          crop.spot.start === place.start &&
          crop.spot.end === place.end &&
          crop.spot.picture === place.picture,
      );
    setBeside(null);
    if (same) openBar(same);
    else {
      setPending({
        ...selected,
        pageNum: pageOf(startOfPlace(place)),
        spot: { in: 'text', ...place },
        attachPng: selected.captureKind === 'crop',
      });
      setOpen(null);
    }
  }

  /** Whatever was open or shown has done its job. */
  function onPagePress() {
    cardAtPress.current = open?.bar ? open.cropId : null;
    onEndPassage();
    setPending(null);
    setBeside(null);
    setOpen((o) => o && { ...o, bar: false });
  }

  function onPenPress() {
    // Undo is for what is drawn from here on, and not for a message being written.
    viewport.current?.focus({ preventScroll: true });
    onPagePress();
  }

  /** What had its card open when the last press began, which closes it. */
  const cardAtPress = useRef<string | null>(null);
  const handlers = useRef<FrameHandlers>(null);
  useLayoutEffect(() => {
    handlers.current = {
      onPress: onPagePress,
      onSelect: (openPart, range) => {
        const { index, part } = openPart;
        const span = index.passageOf(range);
        if (span.end <= span.start) return;
        select(
          { part, ...span },
          { captureKind: 'text_highlight', extractedText: index.textOf(span) },
        );
      },
      onTap: (openPart, { x, y, target }) => {
        const { index, part, document: page } = openPart;
        const element = target.closest('img, svg:not(svg svg), math');
        const picture = index.pictures.findIndex((one) => one.element === element);
        const crop = cropAt(openPart, { x, y });
        if (crop) openBar(crop);
        else if (picture >= 0) {
          const { at } = index.pictures[picture]!;
          select(
            { part, start: at, end: at, picture },
            { captureKind: 'crop', extractedText: element?.getAttribute('alt')?.trim() ?? '' },
          );
        } else if (element) {
          // A formula, whole: half of one means nothing.
          const range = page.createRange();
          range.selectNode(element);
          const start = index.placeOf(range.startContainer, range.startOffset);
          const end = index.placeOf(range.endContainer, range.endOffset);
          if (end > start) {
            select(
              { part, start, end },
              { captureKind: 'text_highlight', extractedText: index.textOf({ start, end }) },
            );
          }
        }
      },
      onLink: followLink,
      onPointLink: (openPart, link) => {
        const target = link && targetOf(openPart.part, link);
        setPointed((now) => {
          const next = target && ('url' in target ? target : { page: pageOf(target) });
          return JSON.stringify(next) === JSON.stringify(now) ? now : next;
        });
      },
      isActive: (openPart, point) => cropAt(openPart, point) !== undefined,
      onZoom: onStep,
    };
  });
  const listen = useCallback(
    (openPart: OpenPart) => listenToFrame(openPart, () => handlers.current!),
    [],
  );

  // The frames hear of the wheel themselves, but not while the pen lies over them.
  useEffect(() => {
    const over = new AbortController();
    if (viewport.current) zoomWithWheel(viewport.current, (by) => stepNow(by), over.signal);
    return () => over.abort();
  }, [viewport]);

  // Tints.
  useEffect(() => {
    for (const { part, document: page, index } of openParts.values()) {
      const marks: Mark[] = [];
      for (const crop of cropsByPart.get(part) ?? []) {
        const tone = toneOf(crop);
        if (!tone || crop.spot.picture !== undefined) continue;
        const ofTutor = tone === 'open' ? 'passage' : 'mark';
        marks.push({ ...crop.spot, tint: crop.byTutor ? ofTutor : tone });
      }
      const add = (place: TextPlace | null | undefined, tint: Mark['tint']) => {
        if (place?.part === part) marks.push({ ...place, tint });
      };
      for (const place of passagePlaces) add(place, passageIsSearch ? 'found' : 'passage');
      for (const spot of covered.flatMap(({ spots }) => spots)) {
        if (spot.in === 'text') add(spot, 'covered');
      }
      for (const place of search.places) add(place, 'found');
      add(search.current, 'current');
      add(pending?.spot, 'pending');
      tintText(page, index, marks);
    }
  }, [
    openParts,
    cropsByPart,
    toneOf,
    passagePlaces,
    passageIsSearch,
    covered,
    search.places,
    search.current,
    pending,
  ]);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || e.altKey || !e.currentTarget.contains(target)) return;
    if (target.closest('input, textarea, [contenteditable="true"], [role="menu"]')) return;
    if (e.key === 'Escape') {
      if (finding && !pending && !open && !beside) closeFind();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key === '=' || e.key === '+') onStep(1);
      else if (e.key === '-') onStep(-1);
      else if (e.key === '0') {
        setText({ size: USUAL_TEXT.size });
        drawings.ask(null);
      } else if (e.key.toLowerCase() === 'c' && !e.shiftKey && inUse.barTarget?.text) {
        void navigator.clipboard.writeText(inUse.barTarget.text);
      } else return;
      e.preventDefault();
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    // On a button, Space presses it.
    const isInText = target === viewport.current || target.nodeName === 'IFRAME';
    if (isInText && /^(?:Page(?:Up|Down)|Home|End| )$/.test(e.key)) {
      trip.current = null;
      if (e.key === 'Home' || e.key === 'End') column.goToEdge(e.key === 'Home' ? 'start' : 'end');
      else column.turn(e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) ? -1 : 1);
    } else if (isInText && /^Arrow(?:Left|Right)$/.test(e.key) && isWider(viewport.current)) {
      viewport.current?.scrollBy({ left: e.key === 'ArrowRight' ? ARROW_STEP : -ARROW_STEP });
    } else if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) turnTo(page + 1);
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) turnTo(page - 1);
    else return;
    e.preventDefault();
  }

  const { outline } = text;
  const contents = useMemo(
    () => outline.map((entry) => ({ ...entry, pageNum: pageOf(entry) })),
    [outline, pageOf],
  );
  const current = useMemo(() => {
    const reading = column.reading;
    const inOrder = outline.every(
      (entry, i) => i === 0 || compareStarts(outline[i - 1]!, entry) <= 0,
    );
    if (inOrder) return lastStartBefore(outline, reading);
    let best = -1;
    outline.forEach((entry, i) => {
      if (compareStarts(entry, reading) > 0) return;
      if (best < 0 || compareStarts(outline[best]!, entry) <= 0) best = i;
    });
    return best;
  }, [column.reading, outline]);

  const barPlace = barCrop?.spot ?? pending?.spot ?? null;
  /** What is selected, or in the open highlight. */
  function passageOf(): Passage {
    const text = inUse.barTarget?.text ?? '';
    const index = barPlace && openParts.get(barPlace.part)?.index;
    const on = barPlace ? pageOf(startOfPlace(barPlace)) : page;
    const passage = {
      text,
      sentences: index && barPlace.end > barPlace.start ? index.sentencesAt(barPlace) : text,
      projectId: resource.projectId,
      file: { id: resource.id, title: resource.title },
      page: on,
      pageName: pageName(resource.id, on),
    };
    return passageAt(passage, (barCrop ?? pending)?.spot);
  }
  /** What a note's sizes are multiplied by: one on a page of a fixed size is as large as there. */
  function noteRatio(part: number): number {
    const size = text.parts[part]?.page;
    if (!size) return ratio ?? 1;
    const scale = pageWidth(settings, column.view.width) / size.width;
    return (scale * BROWSER_SIZE) / settings.size;
  }
  const besidePlace = beside?.place ?? (inUse.barTarget ? barPlace : null);

  return (
    <ReaderFrame
      resource={resource}
      rootRef={root}
      onKeyDown={handleKeyDown}
      narrow={narrow}
      inUse={inUse}
      back={
        back.spot && !drawings.isAskedInVain
          ? {
              page: back.spot.page,
              below: back.spot.page > page,
              onGo: () => {
                const spot = back.spot!;
                back.leave(null);
                trip.current = null;
                column.goToSpot(spot);
              },
              onDismiss: () => back.leave(null),
            }
          : null
      }
      tip={
        drawings.isAskedInVain ? (
          <LargerWithoutDrawings
            onRead={readWithoutDrawings}
            onDismiss={() => {
              drawings.ask(null);
              backToText();
            }}
          />
        ) : (
          <ReaderTip followed={pending !== null} inText />
        )
      }
      toolbar={
        <ReaderToolbar
          resourceId={resource.id}
          page={page}
          pageCount={text.pageStarts.length}
          onGoToPage={goToPage}
          panelOpen={panel.tab !== null}
          onTogglePanel={panel.toggle}
          section={outline[current]?.title ?? ''}
          note={drawings.here === 'aside' ? <DrawingsAside onShow={showDrawings} /> : null}
          onOpenContents={() => panel.show('contents')}
          middle={
            pen.isOn ? (
              <PenTools pen={pen} ink={ink} pageNum={page} narrow={narrow} />
            ) : finding ? (
              <FindBar
                query={query}
                onQuery={setQuery}
                inputRef={findInput}
                search={search}
                onClose={closeFind}
              />
            ) : null
          }
          onFind={openFind}
          narrow={narrow}
          look={
            <TextControls
              narrow={narrow}
              onStep={onStep}
              drawings={drawings.here}
              hasNoRoom={drawings.hasNoRoom}
              onRead={{ without: readWithoutDrawings, with: showDrawings }}
            />
          }
        >
          <DrawButton on={pen.isOn} onToggle={togglePen} />
        </ReaderToolbar>
      }
      panel={
        panel.tab ? (
          <ReaderPanel
            tab={outline.length > 0 ? panel.tab : 'highlights'}
            onTab={panel.show}
            onClose={() => panel.show(null)}
            contentsAre={outline.length > 0 ? 'contents' : 'pages'}
            contents={
              outline.length > 0 ? (
                <Outline
                  entries={contents}
                  current={current}
                  resourceId={resource.id}
                  onGoTo={goTo}
                />
              ) : null
            }
            highlightCount={inUse.highlights.length + ink.drawnPages.length + ofTutor.kept.length}
            highlights={
              <HighlightList
                anchors={inUse.highlights}
                resourceId={resource.id}
                drawnPages={ink.drawnPages}
                renderDrawnPage={(n) => (
                  <DrawnPageRow
                    resourceId={resource.id}
                    pageNum={n}
                    ink={ink}
                    onOpen={() => {
                      goToPage(n);
                      const start = text.pageStarts[n - 1];
                      if (start) drawings.show(start.part);
                    }}
                  />
                )}
                {...drawingRows}
                noteOf={noteOf}
                chatTitleOf={chatTitleOf}
                openCropId={open?.cropId ?? null}
                onOpen={inUse.jumpTo}
                onOpenChat={actions.openChat}
                empty={
                  <Trans comment="Said where the highlights of an e-book will be listed">
                    Drag over text to highlight it, or click a picture.
                  </Trans>
                }
                renderNote={(crop) =>
                  renderNote(crop, {
                    intent: open?.intent ?? null,
                    onIntentTaken: () => setOpen((o) => o && { ...o, intent: null }),
                    onClose: inUse.closeNote,
                  })
                }
              />
            }
            width={panel.width}
            onWidth={panel.onWidth}
            docked={narrow ? 'bottom' : 'side'}
          />
        ) : null
      }
    >
      <div
        ref={viewport}
        role="region"
        aria-label={resource.title}
        tabIndex={0}
        // The scrollbar stays where it is for the pages of the same file.
        dir="ltr"
        onScroll={() => {
          column.onScroll();
          lookPast();
        }}
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        onPointerDown={onUserScroll}
        onKeyDown={(e) => {
          if (/^Arrow(Up|Down)$/.test(e.key)) onUserScroll();
        }}
        className={`min-w-0 flex-1 overflow-y-auto bg-white outline-none [overflow-anchor:none] [scrollbar-gutter:stable] ${isTable ? 'overflow-x-auto' : 'overflow-x-hidden'}`}
      >
        <div
          className="relative"
          style={{ height: column.column.height, ...(isTable && { width: extent }) }}
        >
          {isTable ? (
            <TableHead
              sheetAtTop={sheetAt(text, column.seen.first)}
              topOf={(part) => column.column.tops[part] ?? 0}
              openParts={openParts}
              widthOf={(sheet) => Math.max(column.view.width, tableWidth(sheet, settings.size))}
              viewWidth={column.view.width}
              settings={settings}
              viewport={viewport}
            />
          ) : null}
          {near.map((part, i) => {
            const content = parts[i]?.data;
            const top = column.column.tops[part] ?? 0;
            const height = (column.column.tops[part + 1] ?? top) - top;
            const openPart = openParts.get(part);
            const has = besidePlace?.part === part ? besidePlace : null;
            const isPage = Boolean(text.parts[part]?.page);
            const { strokes, kept } = drawings.shownOf(part);
            const sheet = sheetAt(text, part);
            const wide = wideOf(part);
            const lies = kept && openPart?.width != null ? openPart : null;
            return (
              <PartPlace
                key={part}
                className={`${isPage ? 'mx-auto bg-white shadow-sm ring-1 ring-stone-950/10' : ''} ${has ? 'z-10' : ''}`}
                top={top}
                height={isPage ? height - PAGE_GAP : height}
                width={isPage ? pageWidth(settings, column.view.width) : undefined}
                table={sheet && { wide, extent, view: column.view.width }}
              >
                <div
                  style={lies ? { left: lies.left, width: lies.width! } : undefined}
                  className={`absolute top-0 h-full ${lies ? '' : 'left-0 w-full'}`}
                >
                  {/* How a chapter is laid out can depend on its ink. */}
                  {content && ink.isSettled ? (
                    <TextFrame
                      part={part}
                      content={content}
                      files={files}
                      title={resource.title}
                      settings={settings}
                      theme={theme}
                      ratio={ratio}
                      onRatio={setRatio}
                      windowHeight={column.view.height}
                      windowWidth={wide}
                      density={density}
                      kept={kept}
                      onOpen={column.attach}
                      onHeight={column.measure}
                      listen={listen}
                    />
                  ) : null}
                  {openPart ? (
                    <PartOverlay
                      open={openPart}
                      layout={laid}
                      height={isPage ? height - PAGE_GAP : height}
                      crops={cropsByPart.get(part) ?? NO_CROPS}
                      noteOf={(crop) => noteOf(crop)?.excerpt.trim() ?? ''}
                      toneOf={toneOf}
                      openCropId={open?.cropId ?? null}
                      pending={
                        pending?.captureKind === 'crop' && pending.spot.part === part
                          ? pending.spot
                          : null
                      }
                      printedPages={printedByPart.get(part) ?? NO_PRINTED}
                      items={itemsByPart.get(part) ?? NO_ITEMS}
                      beside={has}
                      shown={passagePlaces}
                      partEnd={partEnd?.part === part ? partEnd : null}
                      isPage={isPage}
                      {...(lies && { room: { left: -lies.left, width: column.view.width } })}
                      {...(wide > column.view.width && { viewWidth: column.view.width })}
                      guided={guided}
                      onOpen={openBar}
                      onOpenNote={(crop) => inUse.openNote(crop, null)}
                      onPointCrop={inUse.pointAt}
                      onOpenChat={actions.openChat}
                      onOpenItem={onOpenItem}
                    >
                      {!has
                        ? null
                        : ({ bbox, lastLine }) =>
                            beside?.kind === 'address' ? (
                              <LinkCard
                                url={beside.url}
                                box={bbox}
                                viewport={viewport}
                                onOpen={() => openAddress(beside.url)}
                              />
                            ) : beside ? (
                              <NoteCard
                                box={bbox}
                                viewport={viewport}
                                content={beside.content}
                                files={files}
                                settings={settings}
                                theme={theme}
                                ratio={noteRatio(beside.target.part)}
                                page={pages.name(resource.id, pageOf(beside.target))}
                                onGo={() => follow(beside.target)}
                                onLink={(link) => {
                                  const target = targetOf(beside.target.part, link);
                                  if (target && 'url' in target) openAddress(target.url);
                                  else if (target) follow(target);
                                }}
                              />
                            ) : barCrop?.marginNote ? (
                              <TutorNoteCard
                                crop={barCrop}
                                bbox={bbox}
                                lastLine={lastLine}
                                viewport={viewport}
                                {...inUse.noteCard}
                              />
                            ) : inUse.barTarget ? (
                              <ActionBar
                                target={{ ...inUse.barTarget, bbox, lastLine }}
                                viewport={viewport}
                                passageOf={passageOf}
                                {...inUse.bar}
                              />
                            ) : null}
                    </PartOverlay>
                  ) : null}
                </div>
                {openPart || isPage ? (
                  <DrawnInPart
                    open={openPart}
                    drawings={drawnParts.get(part) ?? NO_DRAWINGS}
                    playing={playing}
                    laid={laid}
                    width={isPage ? pageWidth(settings, column.view.width) : wide}
                    height={isPage ? height - PAGE_GAP : height}
                    isPage={isPage}
                    isDark={theme.dark}
                  >
                    {(erasable) =>
                      isPage ? (
                        <InkLayer
                          pageNum={pageOf({ part, at: 0, picture: 0 })}
                          ink={ink}
                          pen={pen}
                          width={pageWidth(settings, column.view.width)}
                          height={height - PAGE_GAP}
                          onScroll={(dx, dy) => viewport.current?.scrollBy(dx, dy)}
                          onPress={onPenPress}
                          drawn={erasable}
                        />
                      ) : openPart && hasPage.has(part) && (pen.isOn || strokes.length > 0) ? (
                        <ChapterInk
                          open={openPart}
                          strokes={strokes}
                          kept={kept?.layout ?? null}
                          flowing={flowing}
                          laid={laid}
                          top={top}
                          width={wide}
                          height={height}
                          viewport={viewport}
                          pen={pen}
                          isDark={theme.dark}
                          pageOf={pageOf}
                          onScroll={(dx, dy) => viewport.current?.scrollBy(dx, dy)}
                          onPress={onPenPress}
                          drawn={erasable}
                        />
                      ) : null
                    }
                  </DrawnInPart>
                ) : null}
                {openPart && sheet && part === sheet.part + sheet.parts - 1 ? (
                  <MoreRows sheet={sheet} viewWidth={column.view.width} />
                ) : null}
              </PartPlace>
            );
          })}
        </div>
      </div>

      <PassageStatus shown={passagePlaces.length > 0} isSearch={passageIsSearch} />
      <DrawingStatus drawing={shownDrawing} />
      <UnsavedInk shown={ink.unsaved} />

      {pointed && !beside ? <PointedLink {...pointed} resourceId={resource.id} /> : null}

      {failed && openParts.size === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <p className="max-w-md rounded-xl bg-red-50 p-4 text-xs text-red-800">
            <Trans>Failed to render this page</Trans>
          </p>
        </div>
      ) : openParts.size === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="text-xs text-stone-600">
            <Opening />
          </p>
        </div>
      ) : null}
    </ReaderFrame>
  );
}
