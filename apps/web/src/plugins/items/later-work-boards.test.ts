import type { PluginItem } from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { carriedOver, contentOf, parseItemData } from './item-content.ts';
import type { ItemData } from '../plugin.ts';
import { randomFrom } from '../testing/random.ts';
import { ServerItems } from '../testing/server-items.ts';
import { addDrawing } from '../../../../../plugins/whiteboards/draw-tool.ts';
import boards from '../../../../../plugins/whiteboards/plugin.tsx';

// Excalidraw itself needs a browser with a canvas.
vi.hoisted(() => {
  Object.assign(globalThis, { window: {}, document: { baseURI: 'http://localhost/' } });
});
vi.mock('@excalidraw/excalidraw', () => ({
  FONT_FAMILY: {},
  serializeAsJSON: (elements: { isDeleted?: boolean }[], appState: object, files: object) =>
    JSON.stringify({ elements: elements.filter((el) => !el.isDeleted), appState, files }),
}));

/**
 * The rule of undoing what the tutor changed, with the rules whiteboards have for it and the
 * storage of the server: no sequence of Undo, Redo, Discard and drawings of the tutor's loses work of
 * the learner on a board, unless they were told at the click that costs it. And it takes out and puts
 * back all of the tutor's, or keeping everything would do.
 */

/** For a long run once: `SEEDS=2000 STEPS=60 pnpm exec vp test run <this file>`. */
const SEEDS = Number(process.env.SEEDS ?? 60);
const STEPS = Number(process.env.STEPS ?? 30);

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  groupIds: string[];
  text?: string;
  originalText?: string;
  link?: string | null;
  containerId?: string | null;
  boundElements?: { id: string }[] | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  version?: number;
  customData?: { drawnByTutor?: { id: string; words: string | null } };
}
const board = boards.items!.board!;
const elementsOf = (data: ItemData | null) => (data?.elements as El[] | undefined) ?? [];
const drawingOf = (elements: El[]): ItemData => ({ elements, appState: {}, files: {} });
const drawingsIn = (elements: El[]) =>
  new Set(elements.flatMap((el) => el.groupIds).filter((id) => id.startsWith('tutor_')));
const ids = (elements: El[]) => new Set(elements.map(({ id }) => id));

/** The tutor can say the same as the learner in a drawing of its own, and that goes again. */
const isSaidByTutor = ({ id, text, customData }: El) =>
  customData?.drawnByTutor?.id === id && customData.drawnByTutor.words === text;

/** What of an element is the learner's: that they made it, the words in it, a link on it. */
const theirsIn = (el: El) => [
  ...(el.id.startsWith('mine') && el.type !== 'text' ? [el.id] : []),
  ...(el.text?.startsWith('mine') && !isSaidByTutor(el) ? [`the words ${el.text}`] : []),
  ...(el.link ? [`the link ${el.link}`] : []),
];

/** Each as often as it was: the same words can stand there twice. */
function notIn(has: readonly string[], owed: readonly string[]): string[] {
  const left = [...has];
  return owed.filter((one) => {
    const at = left.indexOf(one);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

function runAtRandom(seed: number) {
  const items = new ServerItems();
  const { store } = items;
  const id = 'pi_board0000001';
  items.add({
    id,
    pluginId: 'whiteboards',
    kind: 'board',
    projectId: 'p',
    title: '',
  } as PluginItem);
  const random = randomFrom(seed);
  const some = <T>(list: readonly T[]): T | undefined => list[random(list.length)];
  let made = 0;
  const element = (by: string, type: string, more: Partial<El> = {}): El => ({
    id: `${by}-${++made}`,
    type,
    x: random(2_000),
    y: random(2_000),
    width: 100,
    height: 60,
    groupIds: [],
    boundElements: null,
    version: 1,
    ...more,
  });
  const text = (by: string, words: string, more: Partial<El> = {}) =>
    element(by, 'text', { text: words, originalText: words, ...more });

  const data = () => parseItemData(items.get(id) ?? null);
  const now = () => elementsOf(data());
  const theirs = () => now().flatMap(theirsIn);
  const saved = () => {
    const has = data();
    return has && contentOf(board, has);
  };
  const save = (elements: El[]) => store.update(id, contentOf(board, drawingOf(elements)));
  const edit = (one: El | undefined, change: Partial<El>) =>
    one && save(now().map((el) => (el.id === one.id ? { ...el, ...change } : el)));

  const steps: string[] = [];
  let owed: string[] = [];
  let openedWith = saved();
  let history = [openedWith];
  let traded = 0;
  let reply = 1;

  const learner: Record<string, () => unknown> = {
    draws: () => save([...now(), element('mine', 'freedraw')]),
    'writes a text': () => save([...now(), text('mine', `mine ${++made}`)]),
    'corrects a label': () => {
      const words = `mine ${++made}`;
      const label = some(now().filter((el) => el.type === 'text'));
      edit(label, { text: words, originalText: words });
    },
    'writes in a shape': () => {
      const shape = some(now().filter((el) => el.type === 'rectangle'));
      if (!shape) return;
      const { id: containerId, groupIds } = shape;
      const words = text('mine', `mine ${++made}`, { containerId, groupIds });
      const bound = [...(shape.boundElements ?? []), { id: words.id }];
      save([
        ...now().map((el) =>
          el === shape || el.id === shape.id ? { ...el, boundElements: bound } : el,
        ),
        words,
      ]);
    },
    'puts a link on something': () => edit(some(now()), { link: `https://mine/${++made}` }),
    'moves something': () => edit(some(now()), { x: random(2_000) }),
    'copies something': () => {
      const one = some(now());
      if (one) save([...now(), { ...one, id: `mine-${++made}`, x: one.x + 300 }]);
    },
    'ties an arrow to a shape': () => {
      const [from, to] = [1, 2].map(() => some(now().filter((el) => el.type === 'rectangle')));
      if (!from || !to) return;
      const startBinding = { elementId: from.id };
      save([
        ...now(),
        element('mine', 'arrow', { startBinding, endBinding: { elementId: to.id } }),
      ]);
    },
    'erases something': () => {
      const one = some(now());
      if (one) save(now().filter((el) => el.id !== one.id && el.containerId !== one.id));
    },
    'steps back': () => {
      const back = some(history.slice(-6));
      if (random(2) === 0 && back) store.update(id, back);
      // Excalidraw counts up what its undo changes.
      else
        save(
          elementsOf(back ? parseItemData(back.data) : null).map((el) => ({
            ...el,
            version: ++made,
          })),
        );
    },
  };

  /** Two boxes, one with words, and an arrow between them. It may say what the learner wrote. */
  const newDrawing = () => {
    const known = some(now().filter((el) => el.text?.startsWith('mine')));
    const words = known && random(2) === 0 ? known.text! : `tutor ${++made}`;
    const [box, other] = [element('tutor', 'rectangle'), element('tutor', 'rectangle')];
    const label = text('tutor', words, { containerId: box.id });
    const arrow = element('tutor', 'arrow', {
      startBinding: { elementId: box.id },
      endBinding: { elementId: other.id },
    });
    return [{ ...box, boundElements: [{ id: label.id }, { id: arrow.id }] }, other, label, arrow];
  };
  const tutor = () => {
    const replaces = random(2) === 0 ? some([...drawingsIn(now())]) : undefined;
    const drawing = { elements: newDrawing(), files: {} } as never;
    const after = addDrawing(data(), drawing, `tutor_${++made}`, replaces);
    if (random(2) === 0) reply++;
    const change = { content: contentOf(board, after), reply: { turnId: `r${reply}` } };
    const done = store.changeByTutor(id, change);
    if ('item' in done) return;
    // They drew between two changes of one reply. A board can always keep that.
    const before = carriedOver(board, done.later);
    expect(before, `seed ${seed}`).not.toBeNull();
    const again = store.changeByTutor(id, { ...change, before: before! });
    expect(again, `seed ${seed}`).toHaveProperty('item');
  };

  /** Presses the button. Returns whether they were told that work of theirs goes. */
  const trade = (): boolean => {
    const at = store.get(id)!.tutorChange;
    if (!at) return false;
    const tutorChange = at === 'in' ? 'out' : 'in';
    const first = store.setTutorChange({ itemId: id, tutorChange });
    if (!('later' in first)) return false;
    const { later } = first;
    const carried = carriedOver(board, later);
    // A board can always keep it, where it is known what they went on from.
    expect(carried === null, `seed ${seed}`).toBe(later.since === null);
    store.setTutorChange({ itemId: id, tutorChange, later: carried ?? 'goes' });
    if (!carried) return true;

    traded++;
    const [was, wanted, is] = [later.since, later.other, items.get(id) ?? null].map((json) =>
      elementsOf(parseItemData(json)),
    ) as [El[], El[], El[]];
    const missing = wanted.filter(
      (el) => !ids(was).has(el.id) && !ids(is).has(el.id) && theirsIn(el).length === 0,
    );
    expect(
      missing.map((el) => el.id),
      `seed ${seed}: the change is there`,
    ).toEqual([]);
    const left = is.filter(
      (el) => ids(was).has(el.id) && !ids(wanted).has(el.id) && theirsIn(el).length === 0,
    );
    expect(
      left.map((el) => el.id),
      `seed ${seed}: nothing of it is left`,
    ).toEqual([]);
    const gone = [...drawingsIn(was)].filter((group) => !drawingsIn(wanted).has(group));
    expect(
      gone.filter((group) => drawingsIn(is).has(group)),
      `seed ${seed}: nor its group`,
    ).toEqual([]);
    const ties = is.flatMap((el) => [
      el.containerId,
      el.startBinding?.elementId,
      el.endBinding?.elementId,
      ...(el.boundElements ?? []).map((bound) => bound.id),
    ]);
    expect(
      ties.filter((to) => to && !ids(is).has(to)),
      `seed ${seed}: tied to nothing`,
    ).toEqual([]);
    return false;
  };

  for (let step = 0; step < STEPS; step++) {
    const at = random(20);
    let name = 'tutor';
    /** What goes now, they took out themselves or were told of. */
    let isTheirDoing = false;
    if (at < 10) {
      name = some(Object.keys(learner))!;
      learner[name]!();
      isTheirDoing = true;
    } else if (at < 14) tutor();
    else if (at < 18) {
      name = 'undo or redo';
      isTheirDoing = trade();
    } else if (at < 19) {
      name = 'opens it again';
      openedWith = saved();
      history = [];
    } else {
      name = 'discard';
      store.discard(id, openedWith);
      isTheirDoing = true;
    }
    const has = theirs();
    steps.push(
      `${name}: ${now()
        .map((el) => [el.id, el.text, el.link].filter(Boolean).join(' '))
        .join(', ')}`,
    );
    const missing = isTheirDoing ? [] : notIn(has, owed);
    if (missing.length > 0) {
      throw new Error(`Seed ${seed} lost ${missing.join(', ')}:\n${steps.join('\n')}`);
    }
    owed = has;
    history.push(saved());
  }
  items.close();
  return traded;
}

describe('what the learner did on a whiteboard after a drawing of the tutor’s', () => {
  it(
    'is never lost, and the drawing goes and comes as a whole',
    () => {
      let traded = 0;
      for (let seed = 1; seed <= SEEDS; seed++) traded += runAtRandom(seed);
      expect(traded).toBeGreaterThan(SEEDS / 4);
    },
    500 * SEEDS,
  );
});
