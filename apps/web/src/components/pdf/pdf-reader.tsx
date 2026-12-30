import { Trans } from '@lingui/react/macro';
import { areaOfDrawing } from '../../lib/drawn/sheets.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import type { ReaderDrawings } from '../../state/tutor-drawings.ts';
import { DrawingStatus } from '../drawn/drawing-status.tsx';
import { useDrawingRows } from '../drawn/use-drawing-rows.tsx';
import type { Crop, NormalizedBBox, PartEnd, Resource, Spot } from '@fairuz/contracts';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LONGEST_SELECTED } from '../../lib/find-on-screen.ts';
import type { PageRange } from '../../lib/page-layout.ts';
import { needsCheck } from '../../lib/link-check.ts';
import { pageName } from '../../lib/page-names.ts';
import { lineStartAt, sameLines, sentencesOn, union } from '../../lib/page-text.ts';
import { passageAt } from '../../plugins/items/place-on-page.ts';
import type { Passage } from '../../plugins/plugin.ts';
import type { ItemsInReader } from '../../state/items-about.ts';
import type { PartStart } from '../../state/reader-focus.ts';
import { type GuidedInReader, useReadPast } from '../guided/guided-in-reader.ts';
import { besidePartEnd, footOf, linesOfEnd } from '../guided/part-end.ts';
import { TutorNoteCard } from '../guided/tutor-note-card.tsx';
import { DrawnPageRow } from '../ink/drawn-page-row.tsx';
import { PenTools } from '../ink/pen-tools.tsx';
import { UnsavedInk } from '../ink/unsaved-ink.tsx';
import { useReaderPen } from '../ink/use-reader-pen.ts';
import { ReaderTip } from '../onboarding/reader-tip.tsx';
import { ActionBar, type BarTarget } from './action-bar.tsx';
import { captureAgain, isOnPage, type PageCrop, type PendingSelection } from './capture.ts';
import { FindBar } from './find-bar.tsx';
import { HighlightList } from './highlight-list.tsx';
import type { NoteIntent } from './highlight-note.tsx';
import { LinkCard, PointedLink } from './link-card.tsx';
import { cropNeedsPicture, linesOfCrop, PdfPage } from './pdf-page.tsx';
import { PassageStatus, ReaderFrame } from './reader-frame.tsx';
import { currentEntry } from '../../lib/outline.ts';
import { Outline, ReaderPanel, Thumbnails } from './reader-panel.tsx';
import { AreaButton, DrawButton, ReaderToolbar, ZoomControls } from './reader-toolbar.tsx';
import { useFindShortcut } from './use-find-shortcut.ts';
import { type HighlightProps, useHighlightInUse } from './use-highlight-in-use.ts';
import { usePageScroll } from './use-page-scroll.ts';
import { type LabelledLink, usePdfDocument } from './use-pdf-document.ts';
import { usePdfSearch } from './use-pdf-search.ts';
import { useReadPages } from './use-read-pages.ts';
import { useReaderPanel } from './use-reader-panel.ts';
import { useWayBack } from './use-way-back.ts';
import { Opening } from '../ui/opening.tsx';

/** Pages kept ready on either side of the ones on screen. */
const PAGES_AHEAD = 1;
/** Paper left above the place a link leads to, as a share of the page. */
const ABOVE_TARGET = 0.02;
/** The same above where a part of something read together ends. */
const ABOVE_PART = 0.045;

/** What every way of reading a file is given. */
export interface ReaderProps extends HighlightProps, ItemsInReader {
  resource: Resource;
  pageNum: number;
  onPageChange: (page: number, options?: { replace?: boolean }) => void;
  onVisiblePages: (pages: PageRange) => void;
  /** Title of the chat a highlight is part of. */
  chatTitleOf: (crop: Crop) => string | null;
  renderNote: (
    crop: Crop,
    request: { intent: NoteIntent | null; onIntentTaken: () => void; onClose: () => void },
  ) => ReactNode;
  /** The page of the passage the tutor or a search is showing, if any. */
  passagePage: number | null;
  /** What it shows are the matches of a search. */
  passageIsSearch: boolean;
  /** A strip that lay over it is seen being lifted. */
  passageIsLifted: boolean;
  /** What the learner is to remember first has a strip over it. */
  covered: readonly { page: number; spots: readonly Spot[] }[];
  /** It is only shown for a moment. */
  passageFades: boolean;
  /** Where it is; empty until found. */
  passageSpots: readonly Spot[];
  /** New each time the tutor shows a passage, so that it scrolls into view again. */
  passageRequest: number;
  /** What the tutor drew on the pages. */
  drawings: ReaderDrawings;
  /** The learner clicked the text: the passage has done its job. */
  onEndPassage: () => void;
  /** What is read together with the tutor in this file. */
  guided: GuidedInReader | null;
  /** Where to go for the part that begins now; `onAtPart` once there. */
  partStart: PartStart | null;
  onAtPart: () => void;
}

interface PdfReaderProps extends ReaderProps {
  pdfBytes: Uint8Array | null;
  loadingPdf: boolean;
  pdfError: string | null;
  onSelectionChange: (selection: PendingSelection | null) => void;
}

/** A PDF as one column of pages, with its toolbar and side panel. */
export function PdfReader({
  resource,
  pdfBytes,
  loadingPdf,
  pdfError,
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
  passagePage,
  passageIsSearch,
  passageIsLifted,
  covered,
  passageFades,
  passageSpots,
  passageRequest,
  drawings,
  onEndPassage,
  guided,
  partStart,
  onAtPart,
  itemsOnPages,
  onOpenItem,
}: PdfReaderProps) {
  const passageBoxes = useMemo(
    () =>
      passageSpots.flatMap((spot) =>
        spot.in !== 'page' ? [] : spot.boxes.length > 0 ? spot.boxes : [spot.bbox],
      ),
    [passageSpots],
  );
  const coveredBoxes = useMemo(() => {
    const byPage = new Map<number, NormalizedBBox[]>();
    for (const { page, spots } of covered) {
      const boxes = spots.flatMap((spot) => (spot.in === 'page' ? spot.boxes : []));
      byPage.set(page, [...(byPage.get(page) ?? []), ...boxes]);
    }
    return byPage;
  }, [covered]);
  const root = useRef<HTMLDivElement | null>(null);
  const panel = useReaderPanel(root);
  const { narrow } = panel;
  const { pdf, error: openError } = usePdfDocument(pdfBytes, resource);
  const outline = pdf?.outline ?? resource.toc;
  const pageCount = pdf?.sizes.length ?? resource.pageCount;

  const scroll = usePageScroll({
    resourceId: resource.id,
    sizes: pdf?.sizes ?? null,
    padding: narrow ? 8 : 20,
    pageNum,
    onPageChange,
  });
  const { viewport, column, page, visible, reveal } = scroll;
  const ready = column.pages.length > 0;

  /** On a page with columns, what comes after the end of a part can be higher up, in the next one. */
  const isInColumns = (end: PartEnd) => {
    const last = linesOfEnd(end).at(-1);
    if (!pdf || !last) return false;
    const { words, lines } = pdf.text(end.pageNum);
    const { rtl } = lineStartAt(words, lines, last);
    const around = lines.map(({ box }) => box);
    return besidePartEnd(around, last, rtl).hasColumns;
  };
  const lookPast = useReadPast(guided, {
    isByHand: scroll.isByHand,
    isPast: (end) => {
      const el = viewport.current;
      const placed = column.pages[end.pageNum - 1];
      if (!el || !pdf || !placed) return null;
      const foot = isInColumns(end) ? 1 : footOf(end);
      return el.scrollTop > placed.top + foot * placed.height;
    },
  });
  const goToPart = useEffectEvent(({ page: from, after }: PartStart) => {
    dismiss();
    trip.current = null;
    // The last line of the part before stays in sight, so that nobody has to look for where it goes on.
    if (after && !isInColumns(after)) scroll.goToSpot(after.pageNum, footOf(after) - ABOVE_PART);
    else goToPage(from);
    onAtPart();
  });
  useEffect(() => {
    if (partStart && ready) goToPart(partStart);
  }, [partStart, ready]);

  const [altHeld, setAltHeld] = useState(false);
  const [areaTool, setAreaTool] = useState(false);
  const revealCrop = useCallback(
    (crop: Crop, history?: { replace?: boolean }) => {
      if (isOnPage(crop)) reveal(crop.pageNum, crop.spot.bbox, history);
    },
    [reveal],
  );
  const inUse = useHighlightInUse<PendingSelection>({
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
    ready,
    needsPicture: (crop) => (pdf && isOnPage(crop) ? cropNeedsPicture(crop, pdf) : null),
    again: (crop) => captureAgain(crop, pdf && isOnPage(crop) ? linesOfCrop(crop) : undefined),
    reveal: revealCrop,
  });
  const { noteOf, pending, setPending, open, setOpen, openBar } = inUse;
  const anchors = useMemo(() => inUse.anchors.filter(isOnPage), [inUse.anchors]);
  const barCrop = inUse.barCrop && isOnPage(inUse.barCrop) ? inUse.barCrop : undefined;

  const back = useWayBack<{ page: number; spot: number }>(
    visible && ((spot) => spot.page >= visible.first && spot.page <= visible.last),
  );
  /** The link under the pointer or in focus. */
  const [pointed, setPointed] = useState<LabelledLink | null>(null);
  /** A web address to look at before it opens. */
  const [asking, setAsking] = useState<{
    page: number;
    url: string;
    boxes: readonly NormalizedBBox[];
  } | null>(null);

  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const findInput = useRef<HTMLInputElement | null>(null);
  /** Where the learner was before a match moved the view, until they move it themselves. */
  const trip = useRef<{
    from: { page: number; spot: number };
    /** Where the next search starts. */
    start: number;
    left: boolean;
  } | null>(null);
  const read = useReadPages(resource, pdf, page);
  const search = usePdfSearch({
    pdf,
    newText: read.newText,
    query: finding ? query : '',
    startPage: () => trip.current?.start ?? page,
    onShow: (target, boxes, stepped) => {
      const [first, ...others] = boxes;
      if (!first) return;
      const now = (trip.current ??= { from: scroll.spot(), start: page, left: false });
      // Back returns to where the learner was, not through every match.
      const leaving = !now.left && target !== now.from.page;
      if (leaving) back.leave(now.from);
      now.left ||= leaving;
      if (stepped) now.start = target;
      reveal(target, others.reduce(union, first), leaving ? {} : { replace: true });
    },
  });
  function goToPage(next: number, options?: { replace?: boolean }) {
    trip.current = null;
    scroll.goToPage(next, options);
  }
  function turnTo(next: number) {
    trip.current = null;
    scroll.turnToPage(next);
  }
  function onUserScroll() {
    trip.current = null;
    scroll.onUserScroll();
  }
  /** Closes what is open on a page. */
  function dismiss() {
    inUse.dismiss();
    setAsking(null);
  }
  const {
    ink,
    pen,
    toggle: togglePen,
  } = useReaderPen(resource.id, {
    onTurnOn: () => {
      dismiss();
      setPending(null);
      setAreaTool(false);
      if (finding) closeFind();
    },
    onDrawings: (ids, to) => void drawings.change(ids, to).catch(() => {}),
  });
  const { showItem } = useReaderFocus.getState();
  const drawingRows = useDrawingRows(resource.id, drawings, {
    onShow: ({ id, pageNum: n }) => {
      goToPage(n);
      showItem({ kind: 'pdf', id: resource.id, page: n, drawing: id });
    },
    setNotice: inUse.setNotice,
    removeMarks: inUse.removeMarks,
  });
  function openFind() {
    pen.putAway();
    if (!finding) trip.current = null;
    const selected = pending?.captureKind === 'text_highlight' ? pending.extractedText : '';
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

  function openAddress(url: string) {
    setAsking(null);
    // The desktop shell hands it to the system's browser.
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  function followLink(link: LabelledLink, onPage: number, unseen = false) {
    const { target, text, boxes } = link;
    if ('url' in target) {
      if (unseen || needsCheck(target.url, text, boxes)) {
        dismiss();
        setAsking({ page: onPage, url: target.url, boxes });
      } else openAddress(target.url);
      return;
    }
    const here = scroll.spot();
    back.leave(here.page === target.page ? null : here);
    const spot = pdf?.doc.placeOf(target) ?? null;
    if (spot === null) goToPage(target.page);
    else scroll.goToSpot(target.page, Math.max(0, spot - ABOVE_TARGET));
  }

  // Ready for PageDown and the arrow keys as soon as it opens, unless the learner is elsewhere.
  useEffect(() => {
    if (document.activeElement === document.body) viewport.current?.focus({ preventScroll: true });
  }, [viewport]);

  useEffect(() => {
    if (visible) onVisiblePages(visible);
  }, [visible, onVisiblePages]);

  // The tutor hears about a selection only while the learner can see it.
  const seen =
    pending && visible && pending.pageNum >= visible.first && pending.pageNum <= visible.last
      ? pending
      : null;
  useEffect(() => onSelectionChange(seen), [seen, onSelectionChange]);
  useEffect(() => () => onSelectionChange(null), [onSelectionChange]);

  // Bring the tutor's passage into view.
  useEffect(() => {
    const [first, ...others] = passageBoxes;
    if (first && passagePage && ready) reveal(passagePage, others.reduce(union, first));
  }, [passageBoxes, passagePage, passageRequest, ready, reveal]);

  // The same for what it drew, once the server has told of it.
  const { newest: shownDrawing, playing } = drawings;
  const latestDrawing = useRef(shownDrawing);
  latestDrawing.current = shownDrawing;
  const shownId = shownDrawing?.id;
  const drawingRequest = shownId && playing.get(shownId);
  useEffect(() => {
    const drawing = shownId && ready ? latestDrawing.current : null;
    const area = drawing && areaOfDrawing(drawing);
    if (area) reveal(drawing.pageNum, area);
  }, [shownId, drawingRequest, ready, reveal]);

  const latestDismiss = useRef(dismiss);
  latestDismiss.current = dismiss;
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(true);
      if (e.key === 'Escape' && !e.defaultPrevented) {
        latestDismiss.current();
        setAreaTool(false);
      }
    };
    const onKeyUp = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false);
    };
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || e.altKey || !e.currentTarget.contains(target)) return;
    if (target.closest('input, textarea, [contenteditable="true"], [role="menu"]')) return;
    if (e.key === 'Escape') {
      if (finding && !pending && !open) closeFind();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key === '=' || e.key === '+') scroll.zoomStep(1);
      else if (e.key === '-') scroll.zoomStep(-1);
      else if (e.key === '0') scroll.zoomTo('fit');
      else if (e.key.toLowerCase() === 'c' && !e.shiftKey && barTarget?.text) {
        void navigator.clipboard.writeText(barTarget.text);
      } else return;
      e.preventDefault();
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) turnTo(page + 1);
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) turnTo(page - 1);
    else return;
    e.preventDefault();
  }

  const anchorsByPage = useMemo(() => {
    const map = new Map<number, PageCrop[]>();
    for (const crop of anchors) map.set(crop.pageNum, [...(map.get(crop.pageNum) ?? []), crop]);
    return map;
  }, [anchors]);
  const barPage = barCrop?.pageNum ?? pending?.pageNum;
  const barTarget: BarTarget | null = inUse.barTarget && {
    ...inUse.barTarget,
    ...(barCrop
      ? { bbox: barCrop.spot.bbox, lastLine: pdf ? linesOfCrop(barCrop).at(-1) : undefined }
      : { bbox: pending!.spot.bbox, lastLine: pending!.spot.boxes.at(-1) }),
  };

  /** What is selected, or in the open highlight. */
  function passageOf(): Passage {
    const text = barTarget?.text ?? '';
    const on = barPage ?? page;
    const { boxes: lines = [], bbox } = pending?.spot ?? {};
    const selected = lines.length > 0 || !bbox ? lines : [bbox];
    const boxes = barCrop && pdf ? linesOfCrop(barCrop) : selected;
    const sentences = pdf ? sentencesOn(pdf.text(on).words, boxes) : '';
    const passage = {
      text,
      // One that goes on over the next page is not all on this one.
      sentences: sentences.includes(text) ? sentences : text,
      projectId: resource.projectId,
      file: { id: resource.id, title: resource.title },
      page: on,
      pageName: pageName(resource.id, on),
    };
    return passageAt(passage, (barCrop ?? pending)?.spot);
  }

  const error = pdfError ?? openError;
  // Pages near the screen, and any page that holds something open.
  const mounted = new Set<number>();
  if (visible) {
    const last = Math.min(column.pages.length, visible.last + PAGES_AHEAD);
    for (let n = Math.max(1, visible.first - PAGES_AHEAD); n <= last; n++) mounted.add(n);
  }
  if (ready && pending) mounted.add(pending.pageNum);
  if (ready && barCrop) mounted.add(barCrop.pageNum);
  if (ready && asking) mounted.add(asking.page);

  return (
    <ReaderFrame
      resource={resource}
      rootRef={root}
      onKeyDown={handleKeyDown}
      narrow={narrow}
      inUse={inUse}
      back={
        back.spot && {
          page: back.spot.page,
          below: back.spot.page > page,
          onGo: () => {
            const { page: from, spot } = back.spot!;
            back.leave(null);
            trip.current = null;
            scroll.goToSpot(from, spot);
          },
          onDismiss: () => back.leave(null),
        }
      }
      tip={pdf ? <ReaderTip followed={pending !== null} /> : null}
      toolbar={
        <ReaderToolbar
          resourceId={resource.id}
          page={page}
          pageCount={pageCount}
          onGoToPage={goToPage}
          panelOpen={panel.tab !== null}
          onTogglePanel={panel.toggle}
          section={outline[currentEntry(outline, page)]?.title ?? ''}
          onOpenContents={() => panel.show('contents')}
          middle={
            pen.isOn ? (
              <PenTools pen={pen} ink={ink} pageNum={page} narrow={narrow} />
            ) : finding ? (
              <FindBar
                query={query}
                onQuery={setQuery}
                inputRef={findInput}
                search={{ ...search, more: read.left > 0 }}
                pagesLeft={read.left}
                onClose={closeFind}
              />
            ) : null
          }
          onFind={openFind}
          narrow={narrow}
          look={
            <ZoomControls
              zoom={scroll.zoom}
              onZoom={scroll.zoomTo}
              onStep={scroll.zoomStep}
              narrow={narrow}
            />
          }
        >
          <AreaButton
            on={areaTool}
            onToggle={() => {
              pen.putAway();
              setAreaTool((on) => !on);
            }}
          />
          <DrawButton on={pen.isOn} onToggle={togglePen} />
        </ReaderToolbar>
      }
      panel={
        panel.tab ? (
          <ReaderPanel
            tab={panel.tab}
            onTab={panel.show}
            onClose={() => panel.show(null)}
            contentsAre={outline.length > 0 || !pdf ? 'contents' : 'pages'}
            contents={
              outline.length > 0 ? (
                <Outline
                  entries={outline}
                  current={currentEntry(outline, page)}
                  resourceId={resource.id}
                  onGoTo={(entry) => goToPage(entry.pageNum)}
                />
              ) : pdf ? (
                <Thumbnails pdf={pdf} resourceId={resource.id} page={page} onGoToPage={goToPage} />
              ) : null
            }
            highlightCount={inUse.highlights.length + ink.drawnPages.length + drawings.kept.length}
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
                    onOpen={() => goToPage(n)}
                  />
                )}
                {...drawingRows}
                noteOf={noteOf}
                chatTitleOf={chatTitleOf}
                openCropId={open?.cropId ?? null}
                onOpen={inUse.jumpTo}
                onOpenChat={actions.openChat}
                empty={<Trans>Drag on a page to highlight text or select an area.</Trans>}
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
        onScroll={() => {
          scroll.onScroll();
          lookPast();
        }}
        // The pages always run from left to right; so must what they scroll in, or every
        // sideways position counts from the wrong edge.
        dir="ltr"
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        onPointerDown={(e) => {
          // Also the scrollbar.
          onUserScroll();
          if (e.target === e.currentTarget) return;
          if ((e.target as HTMLElement).dataset.pageColumn !== undefined) dismiss();
        }}
        onKeyDown={(e) => {
          if (/^(Page|Arrow(Up|Down)|Home|End| )/.test(e.key)) onUserScroll();
        }}
        className="min-w-0 flex-1 overflow-auto bg-stone-200/70 outline-none [overflow-anchor:none] [scrollbar-gutter:stable]"
      >
        <div
          data-page-column
          className="relative"
          style={{ width: column.width, height: column.height }}
        >
          {[...mounted]
            .sort((a, b) => a - b)
            .map((n) => {
              const place = column.pages[n - 1];
              if (!pdf || !place) return null;
              return (
                <PdfPage
                  key={n}
                  pdf={pdf}
                  pageNum={n}
                  resourceId={resource.id}
                  viewport={viewport}
                  place={place}
                  anchors={anchorsByPage.get(n) ?? NO_ANCHORS}
                  noteOf={noteOf}
                  toneOf={inUse.toneOf}
                  openCropId={open?.cropId ?? null}
                  cardCropId={open?.bar ? open.cropId : null}
                  pending={pending?.pageNum === n ? pending : null}
                  forceArea={areaTool || altHeld}
                  passageBoxes={passagePage === n ? passageBoxes : NO_BOXES}
                  passageIsLifted={passageIsLifted}
                  coveredBoxes={coveredBoxes.get(n) ?? NO_BOXES}
                  passageRequest={passageRequest}
                  passageFades={passageFades}
                  found={search.on(n)}
                  guided={guided?.end.pageNum === n ? guided : null}
                  itemsOnPages={itemsOnPages}
                  onOpenItem={onOpenItem}
                  drawings={drawings}
                  ink={ink}
                  pen={pen}
                  onScroll={(dx, dy) => viewport.current?.scrollBy(dx, dy)}
                  onPress={() => {
                    // Undo is for what is drawn from here on, and not for a message being written.
                    if (pen.isOn) viewport.current?.focus({ preventScroll: true });
                    onEndPassage();
                    setPending(null);
                    setAsking(null);
                    setOpen((o) => o && { ...o, bar: false });
                  }}
                  onSelect={(selection) => {
                    // The same text again is the passage that is already there.
                    const same = anchorsByPage
                      .get(n)
                      ?.find(
                        (crop) =>
                          inUse.stands(crop) &&
                          crop.captureKind === selection.captureKind &&
                          sameLines(
                            linesOfCrop(crop),
                            selection.captureKind === 'crop'
                              ? [selection.spot.bbox]
                              : selection.spot.boxes,
                          ),
                      );
                    if (same) openBar(same);
                    else {
                      setPending(selection);
                      setOpen(null);
                    }
                    setAsking(null);
                    // The area button is for one drag; then things decide for themselves again.
                    setAreaTool(false);
                  }}
                  onOpenAnchor={(crop) => {
                    openBar(crop);
                    // What there is to do with it shows where it begins.
                    if (crop.pageNum !== n) revealCrop(crop);
                  }}
                  onOpenNote={(crop) => inUse.openNote(crop, null)}
                  onPointCrop={inUse.pointAt}
                  onOpenChat={actions.openChat}
                  onFollowLink={(link, options) => followLink(link, n, options?.unseen)}
                  onPointLink={setPointed}
                >
                  {asking?.page === n ? (
                    <div dir={document.documentElement.dir} className="contents">
                      <LinkCard
                        url={asking.url}
                        box={asking.boxes.reduce(union)}
                        viewport={viewport}
                        onOpen={() => openAddress(asking.url)}
                      />
                    </div>
                  ) : null}
                  {barTarget && barPage === n ? (
                    <div dir={document.documentElement.dir} className="contents">
                      {barCrop?.marginNote ? (
                        <TutorNoteCard
                          crop={barCrop}
                          bbox={barTarget.bbox}
                          lastLine={barTarget.lastLine}
                          viewport={viewport}
                          {...inUse.noteCard}
                        />
                      ) : (
                        <ActionBar
                          target={barTarget}
                          viewport={viewport}
                          passageOf={passageOf}
                          {...inUse.bar}
                        />
                      )}
                    </div>
                  ) : null}
                </PdfPage>
              );
            })}
        </div>
      </div>

      <PassageStatus shown={passageBoxes.length > 0} isSearch={passageIsSearch} />
      <DrawingStatus drawing={shownDrawing} />
      <UnsavedInk shown={ink.unsaved} />

      {pointed && !asking ? <PointedLink {...pointed.target} resourceId={resource.id} /> : null}

      {error ? (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <p className="max-w-md rounded-xl bg-red-50 p-4 text-xs text-red-800">{error}</p>
        </div>
      ) : loadingPdf || (pdfBytes && !pdf) ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="text-xs text-stone-600">
            <Opening />
          </p>
        </div>
      ) : null}
    </ReaderFrame>
  );
}

const NO_BOXES: readonly NormalizedBBox[] = [];
const NO_ANCHORS: PageCrop[] = [];
