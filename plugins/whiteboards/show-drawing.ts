import {
  CaptureUpdateAction,
  getCommonBounds,
  newElementWith,
  restoreElements,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ItemData } from 'fairuz';
import { saysTheSame } from './carry-over';
import { currentDrawing, partsOf } from './drawing';

/**
 * Puts what the tutor changed on an open board, or takes it back, as one step to undo. The learner
 * may have drawn more since `before`, and may be drawing right now: a stroke goes on only in the
 * very elements that are on the board, so what did not change stays the same.
 */
export function showDrawing(
  api: ExcalidrawImperativeAPI,
  after: ItemData,
  before: ItemData | null,
  isBusy: boolean,
): ItemData {
  const [was, is] = [partsOf(before), partsOf(after)];
  const byId = (elements: readonly ExcalidrawElement[]) =>
    new Map(elements.map((el) => [el.id, el]));
  // As when a board is opened: what is saved can be from an older version. Only for what changed,
  // because this changes elements that are fine too, and leaves out one that was only just begun.
  const restored = restoreElements(is.elements, null);
  const [old, saved, wanted] = [byId(was.elements), byId(is.elements), byId(restored)];
  const added = restored.filter(({ id }) => !old.has(id));
  /** The element as it is to be; the same one when nothing changed about it. */
  const next = (el: ExcalidrawElement): ExcalidrawElement => {
    if (JSON.stringify(old.get(el.id)) === JSON.stringify(saved.get(el.id))) return el;
    // Written in while the change was on its way: that is not in `after`, so it stays, on its own.
    const was = old.get(el.id);
    if (was && !el.isDeleted && !wanted.has(el.id) && !saysTheSame(el, was)) {
      const alone = el.type === 'text' ? { groupIds: [], containerId: null } : { groupIds: [] };
      return newElementWith(el, alone, true);
    }
    // An element that comes back can still be there, deleted.
    const now = wanted.get(el.id) ?? (el.isDeleted ? null : { ...el, isDeleted: true });
    if (!now) return el;
    // Undo knows a changed element by the number that Excalidraw gives it here.
    return newElementWith({ ...now, version: Math.max(el.version, now.version) }, {}, true);
  };

  const files = Object.values(is.files).filter(({ id }) => !(id in was.files));
  if (files.length > 0) api.addFiles(files);
  const onBoard = api.getSceneElementsIncludingDeleted();
  const there = new Set(onBoard.map(({ id }) => id));
  const selected = Object.fromEntries(added.map(({ id }) => [id, true as const]));
  const group = added[0]?.groupIds.at(-1);
  const { viewBackgroundColor } = is.appState;
  const isRecoloured = before && viewBackgroundColor !== was.appState.viewBackgroundColor;
  api.updateScene({
    elements: [...onBoard.map(next), ...added.filter(({ id }) => !there.has(id))],
    appState: {
      ...(isRecoloured && viewBackgroundColor ? { viewBackgroundColor } : {}),
      ...(isBusy || !group
        ? {}
        : { selectedElementIds: selected, selectedGroupIds: { [group]: true as const } }),
    } as Partial<AppState> as AppState,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // At once: a stroke that is begun while the view moves is bent.
  if (!isBusy && added.length > 0 && !isInView(api, added)) {
    api.scrollToContent(added, { fitToContent: true, animate: false });
  }
  return currentDrawing(api);
}

/** The toolbars lie over the edge of the board. */
const EDGE_PX = 60;

function isInView(api: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElement[]): boolean {
  const { scrollX, scrollY, zoom, width, height } = api.getAppState();
  const [left, top, right, bottom] = getCommonBounds(elements);
  const x = (at: number) => (at + scrollX) * zoom.value;
  const y = (at: number) => (at + scrollY) * zoom.value;
  return (
    x(left) >= EDGE_PX &&
    y(top) >= EDGE_PX &&
    x(right) <= width - EDGE_PX &&
    y(bottom) <= height - EDGE_PX
  );
}
