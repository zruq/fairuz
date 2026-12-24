import { exportToBlob } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ItemData } from 'fairuz';
import { partsOf } from './drawing';

/** Longest side of a picture, in pixels. */
const MAX_SIDE = 2000;

/** The whole drawing, on white whatever the theme: that is how the tutor reads it best. */
export function boardPicture(data: ItemData): Promise<Blob | null> {
  const { elements, appState, files } = partsOf(data);
  return pictureOf(elements, appState, files);
}

/** What is selected, or everything when nothing is. */
export function selectionPicture(api: ExcalidrawImperativeAPI): Promise<Blob | null> {
  const elements = api.getSceneElements();
  const appState = api.getAppState();
  const selected = appState.selectedElementIds;
  // Text inside a selected shape is its own element; take it along.
  const chosen =
    Object.keys(selected).length === 0
      ? elements
      : elements.filter(
          (el) =>
            selected[el.id] ||
            ('containerId' in el && el.containerId !== null && selected[el.containerId]),
        );
  return pictureOf(chosen, appState, api.getFiles());
}

async function pictureOf(
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): Promise<Blob | null> {
  if (elements.length === 0) return null;
  return exportToBlob({
    elements: elements as Parameters<typeof exportToBlob>[0]['elements'],
    appState: {
      ...appState,
      exportBackground: true,
      exportWithDarkMode: false,
      viewBackgroundColor: '#ffffff',
    },
    files,
    mimeType: 'image/png',
    exportPadding: 24,
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(2, MAX_SIDE / Math.max(width, height, 1));
      return { width: Math.round(width * scale), height: Math.round(height * scale), scale };
    },
  });
}
