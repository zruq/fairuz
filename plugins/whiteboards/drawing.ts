import { serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ItemData } from 'fairuz';

// Excalidraw loads its fonts at runtime. Serve them from the app bundle (copied there by the
// Vite config) so boards work offline and never reach a CDN. Here, because whatever draws or
// measures needs them, also when no board was opened yet.
declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}
window.EXCALIDRAW_ASSET_PATH = new URL('excalidraw/', document.baseURI).href;

/** A drawing in the format it is saved in. */
export function drawingOf(
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): ItemData {
  return JSON.parse(serializeAsJSON(elements, appState, files, 'local')) as ItemData;
}

/** The same, read back. A deleted element is still on an open board, for undo. */
export function partsOf(data: ItemData | null) {
  const elements = Array.isArray(data?.elements) ? (data.elements as ExcalidrawElement[]) : [];
  return {
    elements: elements.filter((el) => !el.isDeleted),
    appState: (data?.appState ?? {}) as Partial<AppState>,
    files: (data?.files ?? {}) as BinaryFiles,
  };
}

/** What is on the board now. Not for after it closed: then it looks empty. */
export const currentDrawing = (api: ExcalidrawImperativeAPI): ItemData =>
  drawingOf(api.getSceneElementsIncludingDeleted(), api.getAppState(), api.getFiles());
