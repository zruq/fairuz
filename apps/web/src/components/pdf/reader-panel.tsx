import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { TocEntry } from '@fairuz/contracts';
import {
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePageNames } from '../../lib/page-names.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import {
  READER_PANEL_MAX_WIDTH,
  READER_PANEL_MIN_WIDTH,
  type ReaderPanelTab,
} from '../../state/layout-preferences.ts';
import { CloseIcon } from '../ui/icons.tsx';
import { PdfCanvas } from './pdf-canvas.tsx';
import type { OpenPdf } from './use-pdf-document.ts';
import { Button } from '../ui/button.tsx';

interface ReaderPanelProps {
  tab: ReaderPanelTab;
  onTab: (tab: ReaderPanelTab) => void;
  onClose: () => void;
  /** The table of contents, or small pages for a file without one; null when it has neither. */
  contents: ReactNode;
  contentsAre: 'contents' | 'pages';
  highlightCount: number;
  highlights: ReactNode;
  width: number;
  onWidth: (width: number) => void;
  /** Under the pages instead of beside them, when the tab is too narrow for both. */
  docked: 'side' | 'bottom';
}

/** Beside the text: what the file contains, and its highlights. */
export function ReaderPanel({
  tab,
  onTab,
  onClose,
  contents,
  contentsAre,
  highlightCount,
  highlights,
  width,
  onWidth,
  docked,
}: ReaderPanelProps) {
  const { t } = useLingui();
  const panel = useRef<HTMLElement | null>(null);

  return (
    <aside
      ref={panel}
      aria-label={t`Page navigation`}
      style={docked === 'side' ? { width } : undefined}
      className={`relative flex min-h-0 shrink-0 flex-col bg-white ${
        docked === 'side'
          ? 'max-w-[60%] border-e border-stone-200'
          : 'order-last h-[45%] border-t border-stone-200'
      }`}
    >
      <div className="flex h-10 shrink-0 items-center gap-0.5 px-1.5">
        {contents || contentsAre === 'contents' ? (
          <PanelTab current={tab === 'contents'} onClick={() => onTab('contents')}>
            {contentsAre === 'contents' ? (
              <Trans context="PDF table of contents">Contents</Trans>
            ) : (
              <Trans context="PDF page thumbnails">Pages</Trans>
            )}
          </PanelTab>
        ) : null}
        <PanelTab current={tab === 'highlights'} onClick={() => onTab('highlights')}>
          <Trans context="PDF highlights list">Highlights</Trans>
          {highlightCount > 0 ? <span className="text-2xs">{highlightCount}</span> : null}
        </PanelTab>
        <Button
          variant="ghost"
          icon={<CloseIcon size={13} />}
          aria-label={t({ message: 'Close', context: 'close a card' })}
          onClick={onClose}
          className="ms-auto"
        />
      </div>

      {tab === 'highlights' ? highlights : contents}

      {docked === 'side' ? <ResizeEdge panel={panel} width={width} onWidth={onWidth} /> : null}
    </aside>
  );
}

function PanelTab({
  current,
  ...props
}: { current: boolean } & ComponentPropsWithoutRef<'button'>) {
  return <button type="button" aria-pressed={current} className="fairuz-tab" {...props} />;
}

interface PagesProps {
  resourceId: string;
  page: number;
  onGoToPage: (page: number) => void;
}

/** Keeps the entry for the page being read in view as the learner scrolls. */
function useFollow(current: number) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return ref;
}

export function Outline<Entry extends TocEntry>({
  entries,
  current,
  resourceId,
  onGoTo,
}: {
  entries: readonly Entry[];
  /** Index of the heading being read, or -1. */
  current: number;
  resourceId: string;
  onGoTo: (entry: Entry) => void;
}) {
  const pages = usePageNames();
  const list = useFollow(current);
  return (
    <ul
      ref={list as RefObject<HTMLUListElement | null>}
      dir={directionOfText(entries.map(({ title }) => title).join(' '))}
      className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3"
    >
      {entries.map((entry, i) => (
        <li key={`${entry.pageNum}-${i}`}>
          <button
            type="button"
            onClick={() => onGoTo(entry)}
            aria-current={i === current ? 'location' : undefined}
            style={{ paddingInlineStart: `${Math.min(4, entry.level - 1) * 12 + 8}px` }}
            className={`flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-control py-1.5 pe-2 text-start text-sm focus-visible:-outline-offset-2 ${
              i === current
                ? 'bg-chosen-wide font-medium text-stone-950 hover:bg-chosen'
                : `hover:bg-tint ${entry.level > 1 ? 'text-stone-600' : 'text-stone-800'}`
            }`}
          >
            <span dir="auto" title={entry.title} className="min-w-0 truncate">
              {entry.title}
            </span>
            <span className="text-2xs tabular-nums text-stone-500">
              {pages.short(resourceId, entry.pageNum)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const THUMBNAIL_WIDTH = 240;

/** Many PDFs carry no table of contents; small pages are still a way to find one's place. */
export function Thumbnails({ pdf, resourceId, page, onGoToPage }: PagesProps & { pdf: OpenPdf }) {
  const { t } = useLingui();
  const pages = usePageNames();
  const list = useFollow(page);
  return (
    <div
      ref={list as RefObject<HTMLDivElement | null>}
      className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(88px,1fr))] content-start gap-3 overflow-y-auto p-3 pt-1"
    >
      {pdf.sizes.map((size, i) => {
        const current = i + 1 === page;
        const name = pages.short(resourceId, i + 1);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onGoToPage(i + 1)}
            aria-label={t`Page ${ph({ page: name })}`}
            aria-current={current ? 'page' : undefined}
            className="group cursor-pointer outline-none"
          >
            <span
              style={{ aspectRatio: `${size.width} / ${size.height}` }}
              className={`block w-full overflow-hidden rounded-xs bg-white outline-offset-3 outline-nuqta group-focus-visible:outline-2 ${
                current ? 'ring-2 ring-nuqta' : 'ring-1 ring-stone-300 group-hover:ring-stone-500'
              }`}
            >
              <WhenNear root={list}>
                <PdfCanvas pdf={pdf} page={i + 1} width={THUMBNAIL_WIDTH} />
              </WhenNear>
            </span>
            <span
              className={`mt-1 block text-2xs tabular-nums ${current ? 'font-medium text-indigo-700' : 'text-stone-500'}`}
            >
              {name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function WhenNear({
  root,
  children,
}: {
  root: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry?.isIntersecting ?? false),
      { root: root.current, rootMargin: '50% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);
  return (
    <span ref={ref} className="block size-full">
      {near ? children : null}
    </span>
  );
}

const KEY_STEP = 24;

function ResizeEdge({
  panel,
  width,
  onWidth,
}: {
  panel: RefObject<HTMLElement | null>;
  width: number;
  onWidth: (width: number) => void;
}) {
  const { t } = useLingui();
  const start = useRef<{ x: number; width: number; dir: 1 | -1 } | null>(null);
  const direction = () =>
    panel.current && getComputedStyle(panel.current).direction === 'rtl' ? -1 : 1;

  function end() {
    start.current = null;
    delete document.documentElement.dataset.resizing;
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t({ message: 'Resize panel', comment: 'Edge of the PDF reader’s side panel' })}
      aria-valuemin={READER_PANEL_MIN_WIDTH}
      aria-valuemax={READER_PANEL_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width, dir: direction() };
        document.documentElement.dataset.resizing = 'col';
      }}
      onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
        const from = start.current;
        if (from) onWidth(from.width + (e.clientX - from.x) * from.dir);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        onWidth(width + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP) * direction());
      }}
      className="group absolute inset-y-0 end-0 z-20 w-2 translate-x-1/2 cursor-col-resize touch-none outline-none rtl:-translate-x-1/2"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 transition-colors group-hover:bg-nuqta/60 group-focus-visible:bg-nuqta group-active:bg-nuqta rtl:translate-x-1/2"
      />
    </div>
  );
}
