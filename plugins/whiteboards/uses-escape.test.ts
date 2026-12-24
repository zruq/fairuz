import { describe, expect, it } from 'vite-plus/test';
import { usesEscape } from './uses-escape';

type State = Parameters<typeof usesEscape>[0];

const IDLE: State = {
  selectedElementIds: {},
  editingTextElement: null,
  editingLinearElement: null,
  newElement: null,
  resizingElement: null,
  multiElement: null,
  selectionElement: null,
  selectedElementsAreBeingDragged: false,
  isResizing: false,
  isRotating: false,
  isCropping: false,
  openMenu: null,
  openPopup: null,
  openDialog: null,
  openSidebar: null,
  contextMenu: null,
  showHyperlinkPopup: false,
};

describe('usesEscape', () => {
  it('leaves Escape alone when nothing is selected, edited, or open', () => {
    expect(usesEscape(IDLE)).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ['selected elements', { selectedElementIds: { el1: true } }],
    ['editingTextElement', { editingTextElement: { id: 't1' } }],
    ['editingLinearElement', { editingLinearElement: { elementId: 'l1' } }],
    ['newElement', { newElement: { id: 'n1' } }],
    ['resizingElement', { resizingElement: { id: 'r1' } }],
    ['multiElement', { multiElement: { id: 'm1' } }],
    ['selectionElement', { selectionElement: { id: 's1' } }],
    ['dragging selected elements', { selectedElementsAreBeingDragged: true }],
    ['isResizing', { isResizing: true }],
    ['isRotating', { isRotating: true }],
    ['isCropping', { isCropping: true }],
    ['openMenu', { openMenu: 'canvas' }],
    ['openPopup', { openPopup: 'elementStroke' }],
    ['openDialog', { openDialog: { name: 'help' } }],
    ['openSidebar', { openSidebar: { name: 'default' } }],
    ['contextMenu', { contextMenu: { items: [] } }],
    ['showHyperlinkPopup', { showHyperlinkPopup: 'editor' }],
  ])('needs Escape for %s', (_label, state) => {
    expect(usesEscape({ ...IDLE, ...state } as State)).toBe(true);
  });
});
