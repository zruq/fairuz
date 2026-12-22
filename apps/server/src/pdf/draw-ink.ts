import {
  DRAWN_ON_PAPER,
  INK_ON_PAPER,
  INK_UNITS,
  type InkStroke,
  type InkTracer,
  traceInk,
  traceLine,
  type UnitLine,
} from '@fairuz/contracts';
import type { PageInPixels, PdfiumWithHeap } from './draw-region.ts';

/** What PDFium calls: fill whichever way an edge winds; round ends, round corners. */
const FILL_WINDING = 2;
const ROUND = 1;
/** RGBA, as in `drawRegion`. */
const REVERSE_BYTE_ORDER = 0x10;

/** What is drawn on a page: the learner's ink, and lines of the tutor's over it. */
export interface DrawnOver {
  strokes: readonly InkStroke[];
  lines?: readonly UnitLine[];
}

const rgbOf = (hex: string) =>
  [1, 3, 5].map((digit) => Number.parseInt(hex.slice(digit, digit + 2), 16)) as [
    number,
    number,
    number,
  ];

/**
 * Draws ink over what is in a bitmap already, for the tutor to see what the learner sees. The
 * strokes are put on a page of their own, as large as the one they are on, so that the page of the
 * file stays as it is.
 */
export function drawInk(
  mod: PdfiumWithHeap,
  bitmap: number,
  { strokes, lines = [] }: DrawnOver,
  { width, height, offsetX, offsetY }: PageInPixels,
): void {
  const document = mod.FPDF_CreateNewDocument();
  if (!document) throw new Error('FPDF_CreateNewDocument failed');
  const page = mod.FPDFPage_New(document, 0, width, height);
  try {
    if (!page) throw new Error('FPDFPage_New failed');
    const scale = width / INK_UNITS;
    /** Adds a path, traced by `draw`, which says whether it is an edge to fill or a line. */
    const add = (draw: (to: InkTracer) => 'fill' | 'stroke', color: string, size: number) => {
      // Pages of a PDF count from the foot up.
      const at = (x: number, y: number) => [x * scale, height - y * scale] as const;
      let path = 0;
      let [fromX, fromY] = [0, 0];
      const how = draw({
        moveTo: (x, y) => {
          [fromX, fromY] = at(x, y);
          path = mod.FPDFPageObj_CreateNewPath(fromX, fromY);
        },
        lineTo: (x, y) => {
          [fromX, fromY] = at(x, y);
          mod.FPDFPath_LineTo(path, fromX, fromY);
        },
        quadraticCurveTo: (controlX, controlY, x, y) => {
          // PDFium has curves with two controls: each is two thirds of the way to the one.
          const [cx, cy] = at(controlX, controlY);
          const [toX, toY] = at(x, y);
          mod.FPDFPath_BezierTo(
            path,
            fromX + (2 / 3) * (cx - fromX),
            fromY + (2 / 3) * (cy - fromY),
            toX + (2 / 3) * (cx - toX),
            toY + (2 / 3) * (cy - toY),
            toX,
            toY,
          );
          [fromX, fromY] = [toX, toY];
        },
        closePath: () => void mod.FPDFPath_Close(path),
      });
      if (!path) return;
      const [red, green, blue] = rgbOf(color);
      if (how === 'fill') {
        mod.FPDFPath_SetDrawMode(path, FILL_WINDING, false);
        mod.FPDFPageObj_SetFillColor(path, red, green, blue, 255);
      } else {
        mod.FPDFPath_SetDrawMode(path, 0, true);
        mod.FPDFPageObj_SetStrokeColor(path, red, green, blue, 255);
        mod.FPDFPageObj_SetStrokeWidth(path, size * scale);
        mod.FPDFPageObj_SetLineCap(path, ROUND);
        mod.FPDFPageObj_SetLineJoin(path, ROUND);
      }
      // The page owns it from here on.
      mod.FPDFPage_InsertObject(page, path);
    };
    for (const stroke of strokes) {
      add((to) => traceInk(stroke, height / width, to), INK_ON_PAPER[stroke.color], stroke.size);
    }
    for (const line of lines) {
      const trace = (to: InkTracer) => {
        traceLine(line, to);
        return 'stroke' as const;
      };
      add(trace, DRAWN_ON_PAPER, line.size);
    }
    mod.FPDFPage_GenerateContent(page);
    mod.FPDF_RenderPageBitmap(
      bitmap,
      page,
      -offsetX,
      -offsetY,
      width,
      height,
      0,
      REVERSE_BYTE_ORDER,
    );
  } finally {
    if (page) mod.FPDF_ClosePage(page);
    mod.FPDF_CloseDocument(document);
  }
}
