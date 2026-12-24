import type { AppState } from '@excalidraw/excalidraw/types';

type EscapeState = Pick<
  AppState,
  | 'selectedElementIds'
  | 'editingTextElement'
  | 'editingLinearElement'
  | 'newElement'
  | 'resizingElement'
  | 'multiElement'
  | 'selectionElement'
  | 'selectedElementsAreBeingDragged'
  | 'isResizing'
  | 'isRotating'
  | 'isCropping'
  | 'openMenu'
  | 'openPopup'
  | 'openDialog'
  | 'openSidebar'
  | 'contextMenu'
  | 'showHyperlinkPopup'
>;

/**
 * Whether Escape has something to do in Excalidraw: end a selection, a text or a gesture, or close
 * what is open over the canvas.
 */
export function usesEscape(state: EscapeState): boolean {
  return Boolean(
    Object.keys(state.selectedElementIds).length > 0 ||
    state.editingTextElement ||
    state.editingLinearElement ||
    state.newElement ||
    state.resizingElement ||
    state.multiElement ||
    state.selectionElement ||
    state.selectedElementsAreBeingDragged ||
    state.isResizing ||
    state.isRotating ||
    state.isCropping ||
    state.openMenu ||
    state.openPopup ||
    state.openDialog ||
    state.openSidebar ||
    state.contextMenu ||
    state.showHyperlinkPopup,
  );
}
