import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ItemData } from 'fairuz';
import { markAsTutors } from './carry-over';
import { addDrawing } from './draw-tool';
import { showDrawing } from './show-drawing';

let nonce = 1;
// Excalidraw itself needs a browser with a canvas.
vi.mock('@excalidraw/excalidraw', () => ({
  FONT_FAMILY: { Nunito: 6 },
  getCommonBounds: (elements: { x: number; y: number; width: number; height: number }[]) => [
    Math.min(...elements.map(({ x }) => x)),
    Math.min(...elements.map(({ y }) => y)),
    Math.max(...elements.map(({ x, width }) => x + width)),
    Math.max(...elements.map(({ y, height }) => y + height)),
  ],
  CaptureUpdateAction: { IMMEDIATELY: 'IMMEDIATELY' },
  // As the real one: a copy of each, with what older versions left out, and nothing that is tiny.
  restoreElements: (elements: { width: number; height: number; boundElements?: unknown }[]) =>
    elements
      .filter(({ width, height }) => width > 0 || height > 0)
      .map((el) => ({ ...el, boundElements: el.boundElements ?? [] })),
  newElementWith: (element: { version: number }, updates: object) => ({
    ...element,
    ...updates,
    version: element.version + 1,
    versionNonce: ++nonce,
  }),
  serializeAsJSON: (elements: { isDeleted?: boolean }[], appState: object, files: object) =>
    JSON.stringify({ elements: elements.filter((el) => !el.isDeleted), appState, files }),
}));
vi.hoisted(() => {
  Object.assign(globalThis, { window: {}, document: { baseURI: 'http://localhost/' } });
});

interface El {
  id: string;
  type?: string;
  text?: string;
  containerId?: string | null;
  customData?: Record<string, unknown>;
  x: number;
  y: number;
  width: number;
  height: number;
  groupIds: string[];
  isDeleted: boolean;
  boundElements: { id: string }[] | null;
  version: number;
  versionNonce: number;
}
const box = (id: string, x = 0, more: Partial<El> = {}): El => ({
  id,
  x,
  y: 0,
  width: 100,
  height: 100,
  groupIds: [],
  isDeleted: false,
  // Of one that was just drawn.
  boundElements: null,
  version: 1,
  versionNonce: 1,
  ...more,
});
/** One of a drawing that the tutor put there before. */
const byTutor = (id: string, x: number, more: Partial<El> = {}) =>
  markAsTutors(box(id, x, { groupIds: ['tutor_1'], ...more }));
const board = (...elements: El[]): ItemData => ({ elements, appState: {}, files: {} });
const drawing = (...elements: El[]) => ({ elements, files: {} }) as never;
const idsOf = (data: ItemData | null) => (data!.elements as El[]).map(({ id }) => id);

describe('adding a drawing to a board', () => {
  it('puts it beside what is there, as one group', () => {
    const mine = box('mine');
    const after = addDrawing(board(mine), drawing(box('a'), box('b', 200)), 'tutor_1');
    expect(idsOf(after)).toEqual(['mine', 'a', 'b']);
    const [first, ...drawn] = after.elements as El[];
    expect(first).toEqual(mine);
    for (const el of drawn) {
      expect(el.groupIds).toEqual(['tutor_1']);
      expect(el.x >= 100 || el.y >= 100).toBe(true);
    }
    // A new board.
    expect(idsOf(addDrawing(null, drawing(box('a')), 'tutor_1'))).toEqual(['a']);
  });

  it('takes the place of the one it replaces, and says when that is gone', () => {
    const data = board(box('mine', 1000), byTutor('old', 300));
    const after = addDrawing(data, drawing(box('new')), 'tutor_2', 'tutor_1');
    expect(idsOf(after)).toEqual(['mine', 'new']);
    expect((after.elements as El[])[1]!.x).toBe(300);
    expect(() => addDrawing(after, drawing(box('newer')), 'tutor_3', 'tutor_1')).toThrow(
      'There is no drawing tutor_1',
    );
  });
});

describe('replacing a drawing that the learner wrote in', () => {
  const text = (id: string, words: string, more: Partial<El> = {}) =>
    box(id, 0, { type: 'text', text: words, ...more });
  const first = addDrawing(
    board(box('mine', 1000)),
    drawing(box('cell'), text('label', 'Cel', { containerId: 'cell' }), text('title', 'A cell')),
    'tutor_1',
  );
  const elementsOf = (data: ItemData) => data.elements as El[];
  const find = (data: ItemData, id: string) => elementsOf(data).find((el) => el.id === id);
  /** They corrected the label, wrote in the box, and copied it. */
  const written = board(
    ...elementsOf(first).map((el) => (el.id === 'label' ? { ...el, text: 'Cell' } : el)),
    text('note', 'why?', { groupIds: ['tutor_1'], containerId: 'cell' }),
    { ...find(first, 'cell')!, id: 'copy' },
  );

  it('keeps what they wrote and added, on its own and not under the new one', () => {
    const after = addDrawing(written, drawing(box('new')), 'tutor_2', 'tutor_1');
    expect(idsOf(after)).toEqual(['mine', 'label', 'note', 'copy', 'new']);
    for (const id of ['label', 'note']) {
      expect(find(after, id)).toMatchObject({ groupIds: [], containerId: null });
    }
    const kept = elementsOf(after).slice(0, -1);
    const drawn = find(after, 'new')!;
    const isUnder = kept.some(
      (el) => Math.abs(el.x - drawn.x) < 100 && Math.abs(el.y - drawn.y) < 100,
    );
    expect(isUnder).toBe(false);
    // And with the drawing after that one.
    const last = addDrawing(after, drawing(box('last')), 'tutor_3', 'tutor_2');
    expect(idsOf(last)).toEqual(['mine', 'label', 'note', 'copy', 'last']);
  });

  it('lets the new one say it, and knows that it is theirs still', () => {
    const next = drawing(box('new'), text('same', 'Cell'), text('asked', 'why?'));
    const after = addDrawing(written, next, 'tutor_2', 'tutor_1');
    expect(idsOf(after)).toEqual(['mine', 'copy', 'new', 'same', 'asked']);
    const last = addDrawing(after, drawing(box('last')), 'tutor_3', 'tutor_2');
    expect(idsOf(last)).toEqual(['mine', 'copy', 'same', 'asked', 'last']);
  });
});

describe('showing it on an open board', () => {
  /** What it looks at: `new` is at 300, 0. */
  let view = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 800, height: 600 };
  beforeEach(() => {
    view = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 800, height: 600 };
  });
  function openBoard(...elements: El[]) {
    let scene = elements;
    const updateScene = vi.fn((update: { elements: El[]; appState?: object }) => {
      scene = update.elements;
    });
    const scrollToContent = vi.fn();
    const api = {
      getSceneElementsIncludingDeleted: () => scene,
      getAppState: () => view,
      getFiles: () => ({}),
      addFiles: vi.fn(),
      updateScene,
      scrollToContent,
    };
    return { api: api as unknown as ExcalidrawImperativeAPI, updateScene, scrollToContent };
  }
  const old = byTutor('old', 300);
  const before = board(box('mine'), old);
  const after = addDrawing(before, drawing(box('new')), 'tutor_2', 'tutor_1');

  it('keeps what the learner did since, in the very elements they are drawing', () => {
    const [mine, stroke] = [box('mine', 40, { version: 5 }), box('stroke', 600)];
    const { api, updateScene, scrollToContent } = openBoard(mine, old, stroke);
    const data = showDrawing(api, after, before, true);
    expect(idsOf(data)).toEqual(['mine', 'stroke', 'new']);
    const { elements, ...rest } = updateScene.mock.calls[0]![0];
    expect(elements[0]).toBe(mine);
    expect(elements[2]).toBe(stroke);
    // Still there for undo.
    expect(elements[1]).toMatchObject({ id: 'old', isDeleted: true, version: 2 });
    // Excalidraw's undo passes over a change with the same number.
    expect(elements[1]!.versionNonce).not.toBe(old.versionNonce);
    // One step to undo, and what the learner has selected or looks at stays.
    expect(rest).toEqual({ appState: {}, captureUpdate: 'IMMEDIATELY' });
    expect(scrollToContent).not.toHaveBeenCalled();
  });

  it('leaves a stroke that is being drawn alone, also when it has only just begun', () => {
    const [stroke, begun] = [box('stroke', 600), box('begun', 700, { width: 0, height: 0 })];
    // The tutor's change went out with both of them, as they were by then.
    const before = board(old, { ...stroke, width: 10 }, { ...begun });
    const after = addDrawing(before, drawing(box('new')), 'tutor_2', 'tutor_1');
    const { api, updateScene } = openBoard(old, stroke, begun);
    showDrawing(api, after, before, true);
    const { elements } = updateScene.mock.calls[0]![0];
    expect(elements[1]).toBe(stroke);
    expect(elements[2]).toBe(begun);
    expect(elements.map((el) => el.isDeleted)).toEqual([true, false, false, false]);
  });

  it('keeps what was written in the old one while the new one was on its way', () => {
    const label = byTutor('label', 300, { type: 'text', text: 'Cel' });
    const before = board(old, label);
    const after = addDrawing(before, drawing(box('new')), 'tutor_2', 'tutor_1');
    expect(idsOf(after)).toEqual(['new']);
    const { api, updateScene } = openBoard(old, { ...label, text: 'Cell' });
    showDrawing(api, after, before, true);
    expect(updateScene.mock.calls[0]![0].elements).toMatchObject([
      { id: 'old', isDeleted: true },
      { id: 'label', text: 'Cell', isDeleted: false, groupIds: [], containerId: null },
      { id: 'new' },
    ]);
  });

  it('selects it and brings it into view when nobody is busy there', () => {
    const { api, updateScene, scrollToContent } = openBoard(box('mine'), old);
    showDrawing(api, after, before, false);
    expect(updateScene.mock.calls[0]![0].appState).toEqual({
      selectedElementIds: { new: true },
      selectedGroupIds: { tutor_2: true },
    });
    // Not little by little: a stroke that is begun meanwhile would be bent.
    expect(scrollToContent.mock.calls).toMatchObject([
      [[{ id: 'new' }], { fitToContent: true, animate: false }],
    ]);
  });

  it('leaves the view alone when all of it can be seen', () => {
    const moves = (more: Partial<typeof view>) => {
      view = { ...view, scrollX: -200, scrollY: 100, ...more };
      const { api, scrollToContent } = openBoard(box('mine'), old);
      showDrawing(api, after, before, false);
      return scrollToContent.mock.calls.length > 0;
    };
    expect(moves({})).toBe(false);
    // Under a toolbar, too far down, too far to the right, and too close.
    expect(moves({ scrollY: 20 })).toBe(true);
    expect(moves({ scrollY: 500 })).toBe(true);
    expect(moves({ scrollX: 400 })).toBe(true);
    expect(moves({ zoom: { value: 5 } })).toBe(true);
    expect(moves({ zoom: { value: 5 }, width: 2000, height: 2000 })).toBe(false);
  });

  it('takes it back and puts it back, with what was moved since', () => {
    const mine = box('mine');
    const { api, updateScene, scrollToContent } = openBoard(mine, box('new', 200));
    const whole = {
      ...board(box('mine', 50), box('new', 200)),
      appState: { viewBackgroundColor: '#eee' },
    };
    const without = { ...board(mine), appState: { viewBackgroundColor: '#fff' } };
    expect(showDrawing(api, without, whole, false).elements).toMatchObject([{ id: 'mine', x: 0 }]);
    const taken = updateScene.mock.lastCall![0];
    expect(taken.appState).toEqual({ viewBackgroundColor: '#fff' });
    expect(taken.elements).toMatchObject([
      { id: 'mine', x: 0, version: 2 },
      { id: 'new', isDeleted: true, version: 2 },
    ]);
    // There is nothing new to look at.
    expect(scrollToContent).not.toHaveBeenCalled();

    // The deleted one is still there, and must not come twice.
    showDrawing(api, whole, without, false);
    expect(updateScene.mock.lastCall![0].elements).toMatchObject([
      { id: 'mine', x: 50, version: 3 },
      { id: 'new', isDeleted: false, version: 3 },
    ]);
  });
});
