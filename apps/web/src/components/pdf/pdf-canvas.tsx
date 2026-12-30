import type { NormalizedBBox } from '@fairuz/contracts';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { partInView } from '../../lib/page-layout.ts';
import { canvasScale } from '../../lib/pdfium-browser.ts';
import { useHoldsPage } from '../held-page.tsx';
import { placed } from './page-marks.tsx';
import type { OpenPdf } from './use-pdf-document.ts';

/** While zooming, the old picture stretches; it is drawn again once the size settles. */
const REDRAW_DELAY_MS = 140;
/** The same while scrolling over a page too large to be sharp as a whole. */
const SCROLL_SETTLE_MS = 80;
/** Pages around those in view wait until these are on the screen. */
const AROUND_DELAY_MS = 60;

interface PdfCanvasProps {
  pdf: OpenPdf;
  page: number;
  /** CSS width to draw for. The canvas always fills its parent. */
  width: number;
  canvasRef?: RefObject<HTMLCanvasElement | null>;
  /** What the page scrolls in. With it, the part in view stays sharp however far zoomed in. */
  viewport?: RefObject<HTMLElement | null>;
  /** After each drawing, with whether it worked. */
  onDrawn?: (ok: boolean) => void;
}

/** One drawn page. Mounted only for pages near the screen, so a long book costs a few pages. */
export function PdfCanvas({ pdf, page, width, canvasRef, viewport, onDrawn }: PdfCanvasProps) {
  const own = useRef<HTMLCanvasElement | null>(null);
  const ref = canvasRef ?? own;
  const drawn = useRef<OpenPdf | null>(null);
  /** Until then the reader is not shown: a page would come up as empty paper. */
  const [isWaitedFor, setIsWaitedFor] = useState(false);
  useHoldsPage(isWaitedFor);
  useLayoutEffect(() => {
    if (ref.current && isInView(ref.current, viewport?.current)) setIsWaitedFor(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only of the first drawing
  }, []);
  const report = useRef(onDrawn);
  report.current = onDrawn;

  const dpr = Math.max(1.5, window.devicePixelRatio || 1);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    // Even the first drawing waits its turn: a page flown past is unmounted before it starts.
    const timer = window.setTimeout(
      () => {
        try {
          pdf.doc.renderPageToCanvas(page, canvas, width, dpr);
          drawn.current = pdf;
          report.current?.(true);
        } catch (err) {
          console.error(`[fairuz] could not draw page ${page}:`, err);
          report.current?.(false);
        }
        setIsWaitedFor(false);
      },
      drawn.current === pdf
        ? REDRAW_DELAY_MS
        : isInView(canvas, viewport?.current)
          ? 0
          : AROUND_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [pdf, page, width, dpr, ref, viewport]);

  const size = pdf.sizes[page - 1];
  const aspect = size ? size.height / size.width : 1;
  const blurred = viewport && canvasScale(width, aspect, dpr) < Math.min(3, dpr) * 0.95;

  return (
    <>
      <canvas ref={ref} data-pdf-page className="block size-full" />
      {blurred ? (
        <Detail pdf={pdf} page={page} width={width} dpr={dpr} viewport={viewport} />
      ) : null}
    </>
  );
}

function isInView(canvas: Element, view: Element | null | undefined): boolean {
  if (!view) return true;
  const [page, seen] = [canvas.getBoundingClientRect(), view.getBoundingClientRect()];
  return page.bottom >= seen.top && page.top <= seen.bottom;
}

/** The part of a page in view, drawn sharply over the rest. */
function Detail({
  pdf,
  page,
  width,
  dpr,
  viewport,
}: {
  pdf: OpenPdf;
  page: number;
  width: number;
  dpr: number;
  viewport: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const from = useRef(pdf);

  useEffect(() => {
    const canvas = ref.current;
    const view = viewport.current;
    const paper = canvas?.parentElement;
    if (!canvas || !view || !paper) return;
    if (from.current !== pdf) canvas.width = 0;
    from.current = pdf;
    let shown: NormalizedBBox | null = null;
    const draw = () => {
      const part = partInView(paper.getBoundingClientRect(), view.getBoundingClientRect(), shown);
      if (!part) return;
      try {
        pdf.doc.renderPageToCanvas(page, canvas, width, dpr, part);
        Object.assign(canvas.style, placed(part));
        shown = part;
      } catch (err) {
        // The whole page is still there, only less sharp.
        console.error(`[fairuz] could not draw part of page ${page}:`, err);
      }
    };
    let timer = window.setTimeout(draw, REDRAW_DELAY_MS);
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(draw, SCROLL_SETTLE_MS);
    };
    view.addEventListener('scroll', soon, { passive: true });
    const sizes = new ResizeObserver(soon);
    sizes.observe(view);
    return () => {
      window.clearTimeout(timer);
      view.removeEventListener('scroll', soon);
      sizes.disconnect();
    };
  }, [pdf, page, width, dpr, viewport]);

  return <canvas ref={ref} data-pdf-detail className="pointer-events-none absolute" />;
}
