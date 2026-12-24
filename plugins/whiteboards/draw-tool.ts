import { convertToExcalidrawElements, exportToCanvas, FONT_FAMILY } from '@excalidraw/excalidraw';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ItemData, ToolCore } from 'fairuz';
import { markAsTutors, takeOut, untie } from './carry-over';
import { type DrawInput, DrawInputSchema, type SkeletonElement } from './drawing-input';
import { drawingOf, partsOf } from './drawing';
import {
  groupAll,
  type PlacedElement,
  placeDrawing,
  routeBoundArrows,
  TUTOR_GROUP,
} from './placement';

/**
 * How the tutor draws, with Excalidraw's own converters: `convertToExcalidrawElements`
 * for lists of shapes and `@excalidraw/mermaid-to-excalidraw` (lazy-loaded) for Mermaid source. New
 * elements get fresh ids, so nothing of the learner's can be overwritten.
 */

/** Same look as a fresh board: clean lines, plain font. */
const TUTOR_STYLE = { roughness: 0, strokeWidth: 1 } as const;

interface Drawing {
  elements: ExcalidrawElement[];
  files: BinaryFiles;
}

export async function draw(input: unknown, core: ToolCore): Promise<string> {
  const wanted = DrawInputSchema.parse(input);
  const drawing = await makeDrawing(wanted);
  if (drawing.elements.length === 0) throw new Error('The drawing came out empty.');
  const id = `${TUTOR_GROUP}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await core.change(targetOf(wanted), (data) => addDrawing(data, drawing, id, wanted.replaces));
  return `drawingId: ${id}`;
}

function targetOf({ itemId, boardTitle, inNote }: DrawInput): Parameters<ToolCore['change']>[0] {
  const kind = 'board';
  if (itemId) return { kind, itemId };
  if (boardTitle) return { kind, title: boardTitle };
  if (!inNote) return { kind, latest: true };
  const { notePageId, noteTitle = '', caption } = inNote;
  return { kind, inNote: notePageId ? { notePageId } : { noteTitle }, caption };
}

/**
 * The board with the drawing on it: beside everything else, or in place of an older one. What the
 * learner wrote in that one stays, unless the new one says it too.
 */
export function addDrawing(
  data: ItemData | null,
  drawing: Drawing,
  id: string,
  replaces?: string,
): ItemData {
  const board = partsOf(data);
  const isOld = (el: ExcalidrawElement) => el.groupIds.includes(replaces ?? '');
  const old = board.elements.filter(isOld);
  if (replaces && old.length === 0) {
    throw new Error(
      `There is no drawing ${replaces} on this board any more, so nothing was drawn. Leave out \`replaces\` to draw a new one.`,
    );
  }
  const drawings = new Set(replaces ? [replaces] : []);
  const { stays, saidBy } = takeOut(board.elements, isOld, drawings, drawing.elements);
  const isAllGone = stays.length === board.elements.length - old.length;
  const placed = placeDrawing(
    asPlaced(drawing.elements),
    asPlaced(stays),
    // Not over what stays of it.
    asPlaced(isAllGone ? old : []),
  );
  const drawn = asElements(groupAll(placed, id)).map((el) =>
    saidBy.has(el.id) ? el : markAsTutors(el),
  );
  return drawingOf([...untie(stays), ...drawn], board.appState, {
    ...board.files,
    ...drawing.files,
  });
}

// `placement.ts` reads only a few fields of an element, so that it can be tested without a canvas.
const asPlaced = (elements: readonly ExcalidrawElement[]) =>
  elements as unknown as readonly PlacedElement[];
const asElements = (elements: readonly PlacedElement[]) =>
  elements as unknown as readonly ExcalidrawElement[];

/** At an origin of the tutor's own. */
async function makeDrawing(wanted: DrawInput): Promise<Drawing> {
  const { skeletons, files } = wanted.mermaid
    ? await mermaidToSkeletons(wanted.mermaid)
    : { skeletons: (wanted.elements ?? []).map(toSkeleton), files: {} };
  const convert = () => {
    const elements = convertToExcalidrawElements(skeletons, { regenerateIds: true });
    return wanted.mermaid ? elements : asElements(routeBoundArrows(asPlaced(elements)));
  };
  // Boxes are as wide as their text, and a font is only there once something was drawn with it.
  await exportToCanvas({
    elements: convert() as Parameters<typeof exportToCanvas>[0]['elements'],
    files,
    appState: {},
  });
  return { elements: [...convert()], files };
}

function compact<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

function toSkeleton(el: SkeletonElement): ExcalidrawElementSkeleton {
  if (el.type === 'text') {
    return compact({
      ...el,
      fontFamily: FONT_FAMILY.Nunito,
      roughness: 0,
    }) as unknown as ExcalidrawElementSkeleton;
  }
  const label = el.label && compact({ ...el.label, fontFamily: FONT_FAMILY.Nunito });
  return compact({ ...TUTOR_STYLE, ...el, label }) as unknown as ExcalidrawElementSkeleton;
}

interface MermaidModule {
  parseMermaidToExcalidraw: (
    definition: string,
  ) => Promise<{ elements: unknown[]; files?: BinaryFiles }>;
}

async function mermaidToSkeletons(source: string) {
  const { parseMermaidToExcalidraw } =
    (await import('@excalidraw/mermaid-to-excalidraw')) as unknown as MermaidModule;
  const { elements, files = {} } = await parseMermaidToExcalidraw(source).catch(() =>
    // Excalidraw's own Mermaid dialog retries with single quotes: models often quote labels.
    parseMermaidToExcalidraw(source.replace(/"/g, "'")),
  );
  // Mermaid's converter draws in the hand-drawn style; match the board's clean defaults.
  const skeletons = (elements as Record<string, unknown>[]).map((el) => ({
    ...el,
    roughness: 0,
    ...(el.type === 'text' ? { fontFamily: FONT_FAMILY.Nunito } : {}),
    ...(el.label && typeof el.label === 'object'
      ? { label: { ...el.label, fontFamily: FONT_FAMILY.Nunito } }
      : {}),
  }));
  return { skeletons: skeletons as unknown as ExcalidrawElementSkeleton[], files };
}
