import type { ChapterLayout, ReadingPart, TextSettings, TextTheme } from '@fairuz/contracts';
import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { fitWide } from '@fairuz/contracts/in-page';
import { placeChapter } from '../../lib/ink/chapter.ts';
import { TextIndex } from '../../lib/text-index.ts';
import {
  dressFrame,
  frameDocument,
  pageWidth,
  framePolicy,
  sizeRatio,
} from '../../lib/text-style.ts';
import type { OpenPart } from './use-text-column.ts';

/** Between two pages of a fixed size. */
export const PAGE_GAP = 12;

export interface KeptChapter {
  layout: ChapterLayout;
  /** In CSS pixels of its document. */
  ink: { left: number; right: number } | null;
}

interface TextFrameProps {
  part: number;
  content: ReadingPart;
  /** The address of what the file holds. */
  files: string;
  title: string;
  settings: TextSettings;
  theme: TextTheme;
  /** What the book's sizes are multiplied by, or null until a part could tell. */
  ratio: number | null;
  onRatio: (ratio: number) => void;
  /** Of the view. */
  windowHeight: number;
  windowWidth: number;
  /** Pixels of the screen for one of CSS. */
  density: number;
  /** For a chapter that somebody drew in: how it was laid out, and how far the ink goes. */
  kept: KeptChapter | null;
  onOpen: (part: number, open: OpenPart | null) => void;
  onHeight: (part: number, height: number) => void;
  /** Adds what the frame's document has to tell. Returns how to take it away. */
  listen: (open: OpenPart) => () => void;
}

/**
 * How the frame of a chapter that keeps its lines is shown. Lines are broken in pixels of the
 * screen, so it is always laid out with as many of those as when it was drawn in, and then made
 * larger or smaller as a whole.
 */
function keptStyle(
  layout: ChapterLayout,
  { density, scale, tall }: { density: number; scale: number; tall: number },
): CSSProperties {
  const zoom = layout.density / density;
  const rest = scale / zoom;
  return {
    width: layout.width,
    height: Math.ceil(tall),
    // Without either while nothing has changed: letters are drawn sharper then.
    ...(Math.abs(zoom - 1) > 1e-6 && { zoom }),
    ...(Math.abs(rest - 1) > 1e-6 && { transform: `scale(${rest})` }),
  };
}

/**
 * One part of a text, in a document of its own: a book's styles must not reach the window, nor the
 * window's the book. The document comes from anywhere, so it runs nothing (`sandbox` without
 * `allow-scripts`) and loads nothing but the file's own pictures and styles (its policy). It has
 * the window's origin only so that the window can read and tint its text.
 */
export function TextFrame({
  part,
  content,
  files,
  title,
  settings,
  theme,
  ratio,
  onRatio,
  windowHeight,
  windowWidth,
  density,
  kept,
  onOpen,
  onHeight,
  listen,
}: TextFrameProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [loaded, setLoaded] = useState<Pick<OpenPart, 'part' | 'document' | 'index'> | null>(null);
  const [open, setOpen] = useState<OpenPart | null>(null);
  /** Of the document of a chapter that keeps its lines, in CSS pixels of its own. */
  const [tall, setTall] = useState(0);
  const { page } = content;
  /** A page of a fixed size is made as wide as a column of text would be. */
  const pageScale = page ? pageWidth(settings, windowWidth) / page.width : 1;
  const policy = framePolicy(files, window.location.origin);
  // Written once: later changes of the look are put on the document that is there.
  const [firstTheme] = useState(theme);
  const html = useMemo(
    () => frameDocument(content, { files, policy, theme: firstTheme }),
    [content, files, policy, firstTheme],
  );

  function take() {
    const document = frame.current?.contentDocument;
    if (!document?.body || document.URL !== 'about:srcdoc') return;
    setLoaded({ part, document, index: new TextIndex(document.body) });
  }

  const layout = kept?.layout ?? null;
  // What the learner chooses now is nothing to a chapter that keeps its lines.
  const set = layout ?? settings;
  const times = layout?.ratio ?? ratio ?? 1;
  const mostHeight = layout?.windowHeight ?? windowHeight;
  const width = layout?.width ?? null;
  useLayoutEffect(() => {
    if (!loaded || page) return;
    const { document } = loaded;
    const look = { settings: set, theme, ratio: times, windowHeight: mostHeight, width };
    dressFrame(document.documentElement, look);
    fitWide(document);
    const own = ratio === null ? sizeRatio(document) : null;
    if (own !== null) onRatio(own);
  }, [loaded, page, set, theme, times, mostHeight, width, ratio, onRatio]);

  const { left: inkLeft, right: inkRight } = kept?.ink ?? {};
  const place = (now: NonNullable<typeof loaded>) => {
    const root = now.document.documentElement;
    const { height } = root.getBoundingClientRect();
    let lies: Pick<OpenPart, 'scale' | 'left' | 'width'> = { scale: 1, left: 0, width: null };
    if (page) lies.scale = pageScale;
    else if (layout) {
      const { left, right } = now.document.body.getBoundingClientRect();
      const ink = inkLeft === undefined ? null : { left: inkLeft, right: inkRight! };
      const { size } = settings;
      const at = placeChapter({ layout, size, view: windowWidth, column: { left, right }, ink });
      lies = { ...at, width: layout.width * at.scale };
      setTall(height);
    }
    const next = { ...now, ...lies };
    const isSame =
      open?.document === next.document &&
      open.scale === next.scale &&
      open.left === next.left &&
      open.width === next.width;
    if (!isSame) setOpen(next);
    onOpen(part, isSame ? open : next);
    onHeight(part, page ? page.height * lies.scale + PAGE_GAP : height * lies.scale);
  };
  const placeNow = useEffectEvent(place);
  useLayoutEffect(() => {
    if (loaded) placeNow(loaded);
  }, [
    loaded,
    page,
    pageScale,
    set,
    theme,
    times,
    mostHeight,
    width,
    settings.size,
    windowWidth,
    density,
    inkLeft,
    inkRight,
  ]);

  useEffect(() => {
    if (!open) return;
    if (page) return listen(open);
    const root = open.document.documentElement;
    const tell = () => {
      const { height } = root.getBoundingClientRect();
      if (open.width !== null) setTall(height);
      onHeight(part, height * open.scale);
    };
    let width = root.clientWidth;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth !== width) fitWide(open.document);
      width = root.clientWidth;
      // Before the browser draws it: a step later, the text would jump and come back.
      flushSync(tell);
    });
    observer.observe(root);
    // Letters of another font have other widths, and stand elsewhere on their lines.
    const { fonts } = open.document;
    const refit = () => {
      fitWide(open.document);
      tell();
      // As tall as before, it would tell nobody that things have moved: the place being read, ink.
      onOpen(part, open);
    };
    fonts.addEventListener('loadingdone', refit);
    const stop = listen(open);
    return () => {
      observer.disconnect();
      fonts.removeEventListener('loadingdone', refit);
      stop();
    };
  }, [open, page, part, onOpen, onHeight, listen]);
  useEffect(() => () => onOpen(part, null), [part, onOpen]);
  useLayoutEffect(() => {
    const element = frame.current;
    const view = element?.closest<HTMLElement>('[role="region"]');
    // Keys keep working when the part that had them scrolls out of reach.
    return () => {
      if (document.activeElement === element) view?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-same-origin"
      srcDoc={html}
      onLoad={take}
      className={`block border-0 ${page || layout ? 'origin-top-left' : 'size-full'} ${open ? '' : 'invisible'}`}
      style={
        page
          ? { width: page.width, height: page.height, transform: `scale(${pageScale})` }
          : {
              colorScheme: theme.dark ? 'dark' : 'light',
              ...(layout && keptStyle(layout, { density, scale: open?.scale ?? 1, tall })),
            }
      }
    />
  );
}
