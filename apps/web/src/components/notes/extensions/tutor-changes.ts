import type { NoteSwap } from '@fairuz/contracts';
import { history, undoDepth } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import {
  canTakeBack,
  changeMarks,
  didStep,
  isAllBack,
  type TakenBack,
  takenBackAtOpening,
} from '../note-changes.ts';

/** What a reply changed in the note, for as long as it can be undone. */
export interface ShownChange {
  id: string;
  swap: NoteSwap;
  /** The learner took it back, with Undo or with Ctrl+Z. */
  isUndone: boolean;
}
export type WrittenChange = Pick<ShownChange, 'id' | 'swap'>;

/** Of each change the places that were taken back, by its id. */
type Back = ReadonlyMap<string, TakenBack>;

interface Shown {
  changes: readonly ShownChange[];
  back: Back;
  /** Written here, and the server has not answered yet. */
  unsaved: ReadonlySet<string>;
  shown: DecorationSet;
}
type Told =
  | { changes: readonly ShownChange[] }
  | { written: readonly WrittenChange[] }
  | { takenBack: ReadonlySet<string> };
const key = new PluginKey<Shown>('tutorChanges');

/**
 * A text that the note had since the first change in it, with how the changes stood then. Ctrl+Z and
 * redo lead back to one of these, so what they do to a change is known and never guessed. `depth`
 * tells two that say the same apart: how many steps can be undone from there.
 */
interface Seen {
  doc: ProseMirrorNode;
  depth: number | null;
  /** One that is not in it was not written yet. */
  back: Back;
}
const MOST_SEEN = 600;

// The key that Ctrl+Z and redo leave on their steps is not given out by itself.
const HISTORY = (history() as unknown as { key: string }).key;

const allOf = ({ places }: NoteSwap): TakenBack => new Set(places.keys());
const NONE: TakenBack = new Set();
const isSameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function shownIn(doc: ProseMirrorNode, state: Omit<Shown, 'shown'>): Shown {
  const { changes, back } = state;
  const beside = changeMarks(
    doc,
    changes.map(({ swap }) => swap),
    changes.map(({ id }) => back.get(id) ?? NONE),
  ).map(({ from, to, is }) => Decoration.node(from, to, { class: `tutor-${is}` }));
  return { ...state, shown: DecorationSet.create(doc, beside) };
}

/** What the server has of the changes, with those it has not heard of yet. */
function withChanges(
  { changes, back, unsaved }: Shown,
  told: readonly ShownChange[],
  doc: ProseMirrorNode,
  seen: Seen[],
): Omit<Shown, 'shown'> {
  const isTold = new Set(told.map(({ id }) => id));
  const waiting = changes.filter(({ id }) => unsaved.has(id) && !isTold.has(id));
  const opened = takenBackAtOpening(doc, told);
  const now = new Map(back);
  for (const [i, { id }] of told.entries()) {
    if (now.has(id)) continue;
    now.set(id, opened[i]!);
    // It was so from the beginning, before the server had said anything of it.
    for (const one of seen) one.back = new Map(one.back).set(id, opened[i]!);
  }
  return {
    changes: [...told, ...waiting],
    back: now,
    unsaved: new Set(waiting.map(({ id }) => id)),
  };
}

/** What a step of Ctrl+Z or redo made of the changes. */
function afterHistory(
  tr: Transaction,
  { changes, back }: Shown,
  seen: readonly Seen[],
  depth: number,
): Back {
  const same = seen.filter(({ doc }) => doc.eq(tr.doc));
  // Before the first of them there was no change either.
  const first = seen.find((one) => one.depth !== null && depth < one.depth);
  const then = same.findLast((one) => one.depth === depth) ?? same.at(-1) ?? first;
  if (!then) return back;
  return new Map(changes.map(({ id, swap }) => [id, then.back.get(id) ?? allOf(swap)]));
}

function withStep(
  tr: Transaction,
  swap: NoteSwap,
  was: TakenBack = NONE,
  counts: 'came in' | 'went back',
): TakenBack {
  const now = new Set(was);
  for (const [k, did] of didStep(tr.before, tr.doc, swap).entries()) {
    if (did !== counts) continue;
    if (did === 'went back') now.add(k);
    else now.delete(k);
  }
  return now;
}

function nextState(
  tr: Transaction,
  state: Shown,
  seen: Seen[],
  depth: number | null,
): Omit<Shown, 'shown'> {
  const told = tr.getMeta(key) as Told | undefined;
  if (told && 'changes' in told) return withChanges(state, told.changes, tr.doc, seen);
  const { changes, unsaved } = state;
  if (depth !== null) return { ...state, back: afterHistory(tr, state, seen, depth) };
  const back = new Map(state.back);
  if (told && 'written' in told) {
    // Where it puts back what an earlier one took, that one is taken back with it.
    for (const { id, swap } of changes) {
      back.set(id, withStep(tr, swap, back.get(id), 'went back'));
    }
    // Of several that waited, one can put back what another did in this same step.
    for (const [i, { id, swap }] of told.written.entries()) {
      const later = told.written.slice(i + 1).flatMap((one) => one.swap.places);
      const isBack = (place: NoteSwap['places'][number]) =>
        later.some(
          (one) => isSameJson(one.before, place.after) && isSameJson(one.after, place.before),
        );
      back.set(id, new Set(swap.places.flatMap((place, k) => (isBack(place) ? [k] : []))));
    }
    return {
      changes: [...changes, ...told.written.map((one) => ({ ...one, isUndone: false }))],
      back,
      unsaved: new Set([...unsaved, ...told.written.map(({ id }) => id)]),
    };
  }
  if (told) {
    const first = changes.findIndex(({ id }) => told.takenBack.has(id));
    for (const [i, { id, swap }] of changes.entries()) {
      if (told.takenBack.has(id)) back.set(id, allOf(swap));
      // An earlier one can be there again. Never a later one, or Undo would go round in a circle.
      else if (i < first) back.set(id, withStep(tr, swap, back.get(id), 'came in'));
    }
  }
  // What they write says nothing: for a moment a line can say what the old one did.
  return { ...state, back };
}

/** A line beside what the tutor changed, while the learner can undo it. Not part of the note. */
export const TutorChanges = Extension.create({
  name: 'tutorChanges',
  addProseMirrorPlugins() {
    /** The last one last. */
    const seen: Seen[] = [];
    return [
      new Plugin<Shown>({
        key,
        state: {
          init: () => ({
            changes: [],
            back: new Map(),
            unsaved: new Set(),
            shown: DecorationSet.empty,
          }),
          apply(tr, state, before) {
            const told = tr.getMeta(key) as Told | undefined;
            const isTold =
              told !== undefined &&
              !('changes' in told && told.changes.length === 0 && state.changes.length === 0);
            // Nothing of it matters in a note that the tutor never changed.
            if (!isTold && (!tr.docChanged || state.changes.length === 0)) return state;
            const depth = undoDepth(before);
            if (seen.at(-1)?.doc !== tr.before) {
              seen.push({ doc: tr.before, depth, back: state.back });
            }
            // Only the step after it tells how deep the last one was.
            seen.at(-1)!.depth = depth;

            const step = tr.getMeta(HISTORY) as { redo: boolean } | undefined;
            const isStep = tr.docChanged && step !== undefined;
            const now = nextState(tr, state, seen, isStep ? depth + (step.redo ? 1 : -1) : null);
            if (tr.docChanged) seen.push({ doc: tr.doc, depth: null, back: now.back });
            else seen.at(-1)!.back = now.back;
            if (seen.length > MOST_SEEN) seen.splice(0, MOST_SEEN / 2);
            return shownIn(tr.doc, now);
          },
        },
        props: { decorations: (state) => key.getState(state)?.shown },
      }),
    ];
  },
});

export function showTutorChanges(editor: Editor, changes: readonly ShownChange[]): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(key, { changes } satisfies Told).setMeta('addToHistory', false),
  );
}

/** Says that this step writes these changes, or takes these back. */
export const writing = (tr: Transaction, written: readonly WrittenChange[]): Transaction =>
  tr.setMeta(key, { written } satisfies Told);
export const takingBack = (tr: Transaction, ids: ReadonlySet<string>): Transaction =>
  tr.setMeta(key, { takenBack: ids } satisfies Told);

/** How the changes stand, by their ids: what `Undo` can take back, and what was taken back already. */
export interface Standings {
  canTakeBack: readonly string[];
  undone: readonly string[];
  there: readonly string[];
}

export function standingsIn(state: EditorState): Standings {
  const changes = shownChanges(state);
  const back = takenBackIn(state);
  const undone = changes.filter(({ swap }, i) => isAllBack(swap, back[i]));
  const idsOf = (all: readonly ShownChange[]) => all.map(({ id }) => id);
  const swaps = changes.map(({ swap }) => swap);
  return {
    canTakeBack: canTakeBack(state.doc, swaps, back).map((i) => changes[i]!.id),
    undone: idsOf(undone),
    there: idsOf(changes.filter((one) => !undone.includes(one))),
  };
}

export const shownChanges = (state: EditorState): readonly ShownChange[] =>
  key.getState(state)?.changes ?? [];

/** Which places the learner took back, beside `shownChanges`. */
export function takenBackIn(state: EditorState): readonly TakenBack[] {
  const back = key.getState(state)?.back;
  return shownChanges(state).map(({ id }) => back?.get(id) ?? NONE);
}
