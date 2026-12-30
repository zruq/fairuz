import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  type EditorState,
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import { findDuplicateItems } from '../notes/extensions/plugin-item-logic.ts';
import type { FieldPictures } from './rich-field.tsx';

const isPicture = (node: ProseMirrorNode | null | undefined) => node?.type.name === 'noteImage';

function find(doc: ProseMirrorNode, isIt: (node: ProseMirrorNode) => boolean): number | null {
  let found: number | null = null;
  doc.descendants((node, pos) => {
    if (found === null && isPicture(node) && isIt(node)) found = pos;
    return found === null;
  });
  return found;
}

/** The end of the table that this is in. The Markdown of a table has no room for a picture. */
function afterTable(doc: ProseMirrorNode, pos: number): number | null {
  const $pos = doc.resolve(pos);
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    if ($pos.node(depth).type.name === 'table') return $pos.after(depth);
  }
  return null;
}

/** The cursor goes under the picture, on a line that is made when there is none. */
function goUnder(tr: Transaction, picture: number): Transaction {
  const after = picture + 1;
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) {
    tr.insert(after, tr.doc.type.schema.nodes.paragraph!.create());
  }
  return tr.setSelection(TextSelection.create(tr.doc, after + 1));
}

const sketchesIn = (doc: ProseMirrorNode) => {
  const sketches: { pos: number; itemId: string }[] = [];
  doc.descendants((node, pos) => {
    if (isPicture(node) && node.attrs.sketchId) {
      sketches.push({ pos, itemId: String(node.attrs.sketchId) });
    }
  });
  return sketches;
};

/**
 * What came in with a paste or a drop. The copy of a sketch is a picture of it: two that are the same
 * sketch would write over each other. And a picture in a table goes under it.
 */
function tidy(
  transactions: readonly Transaction[],
  before: EditorState,
  { doc, tr }: EditorState,
): Transaction | null {
  if (!transactions.some(({ docChanged }) => docChanged)) return null;
  const copies = findDuplicateItems(sketchesIn(before.doc), sketchesIn(doc), (pos) => {
    let at = pos;
    for (const { mapping } of transactions) {
      const mapped = mapping.mapResult(at);
      if (mapped.deleted) return { pos: mapped.pos, deleted: true };
      at = mapped.pos;
    }
    return { pos: at, deleted: false };
  });
  const isCopy = new Set(copies.map(({ pos }) => pos));
  doc.descendants((node, pos) => {
    if (!isPicture(node)) return;
    const table = afterTable(doc, pos);
    if (!isCopy.has(pos) && table === null) return;
    const attrs = isCopy.has(pos) ? { ...node.attrs, sketchId: null } : node.attrs;
    const at = tr.mapping.map(pos);
    // Of a sketch without a picture yet there is nothing to copy.
    const isNothing = !attrs.drawingId && !attrs.sketchId && !attrs.cropId;
    if (table === null && !isNothing) {
      tr.setNodeMarkup(at, undefined, attrs);
      return;
    }
    const isAlone = doc.resolve(pos).parent.childCount === 1;
    const line = doc.type.schema.nodes.paragraph!;
    if (isAlone) tr.replaceWith(at, at + node.nodeSize, line.create());
    else tr.delete(at, at + node.nodeSize);
    if (!isNothing) tr.insert(tr.mapping.map(table!), node.type.create(attrs));
  });
  return tr.docChanged ? tr : null;
}

function writeUnder(view: EditorView, text: string): boolean {
  const { selection, tr } = view.state;
  if (!(selection instanceof NodeSelection) || !isPicture(selection.node)) return false;
  view.dispatch(goUnder(tr, selection.from).insertText(text).scrollIntoView());
  return true;
}

/** Whether they are drawing on this one. */
const isOpenAt = (view: EditorView, pos: number): boolean => {
  const dom = view.nodeDOM(pos);
  return dom instanceof Element && dom.querySelector('.answer-canvas') !== null;
};

/**
 * Whether this key would take away the sketch that they are drawing on: from the line under it or over
 * it, a Backspace too many would.
 */
function takesOpenSketch(view: EditorView, key: string): boolean {
  if (key !== 'Backspace' && key !== 'Delete') return false;
  const { selection } = view.state;
  if (selection instanceof NodeSelection) return isOpenAt(view, selection.from);
  const { $from, empty } = selection;
  if (!empty || $from.depth === 0) return false;
  if (key === 'Backspace') {
    if ($from.parentOffset > 0) return false;
    const before = view.state.doc.resolve($from.before());
    return isPicture(before.nodeBefore) && isOpenAt(view, before.pos - 1);
  }
  if ($from.parentOffset < $from.parent.content.size) return false;
  const after = view.state.doc.resolve($from.after());
  return isPicture(after.nodeAfter) && isOpenAt(view, after.pos);
}

/** Only in the field of an answer: elsewhere pictures are as in a note. */
export const picturesInAnswer = ({
  isAnswer,
  hint,
}: {
  isAnswer: () => boolean;
  /** Says on the empty line under a last picture that they can go on there. */
  hint: () => string | undefined;
}) =>
  Extension.create({
    name: 'picturesInAnswer',
    // Before what else takes these keys.
    priority: 1000,
    addProseMirrorPlugins: () => [
      new Plugin({
        appendTransaction: (transactions, before, now) =>
          isAnswer() ? tidy(transactions, before, now) : null,
        props: {
          handleKeyDown(view, event) {
            if (!isAnswer()) return false;
            // An accent or an input method composes in place, before any text comes: move first.
            const composes =
              event.key === 'Dead' || event.key === 'Process' || event.keyCode === 229;
            const { selection, tr } = view.state;
            if (composes && selection instanceof NodeSelection && isPicture(selection.node)) {
              view.dispatch(goUnder(tr, selection.from));
              return false;
            }
            return takesOpenSketch(view, event.key);
          },
          // What they write goes under a picture that is selected, and never in its place.
          handleTextInput: (view, _from, _to, text) => isAnswer() && writeUnder(view, text),
          handleDOMEvents: {
            // Not from the keyboard, such as from the emoji panel of the system.
            beforeinput(view, event) {
              if (!isAnswer() || event.inputType !== 'insertText' || !event.data) return false;
              if (!writeUnder(view, event.data)) return false;
              event.preventDefault();
              return true;
            },
          },
          handlePaste(view) {
            const { selection, tr } = view.state;
            if (isAnswer() && selection instanceof NodeSelection && isPicture(selection.node)) {
              view.dispatch(goUnder(tr, selection.from));
            }
            return false;
          },
          decorations: ({ doc }) => {
            const words = hint();
            const [last, before] = [doc.lastChild, doc.maybeChild(doc.childCount - 2)];
            const isUnder = isPicture(before) && last?.type.name === 'paragraph';
            if (!words || !last || !isUnder || last.childCount > 0) return null;
            const to = doc.content.size;
            const attributes = { class: 'is-empty', 'data-hint': words };
            return DecorationSet.create(doc, [Decoration.node(to - last.nodeSize, to, attributes)]);
          },
        },
      }),
    ],
  });

export const picturesOf = (editor: Editor, isUsed: () => boolean): FieldPictures => ({
  insert({ drawingId = null, sketchId = null }) {
    if (editor.isDestroyed) return;
    const { tr, schema } = editor.state;
    const alt = sketchId ? 'sketch' : 'image';
    const node = schema.nodes.noteImage!.create({ drawingId, sketchId, alt });
    // After what is selected, never over it. An empty line makes room for it.
    const at = isUsed() ? tr.selection.to : Selection.atEnd(tr.doc).to;
    const table = afterTable(tr.doc, at);
    if (table === null) tr.replaceRangeWith(at, at, node);
    else tr.insert(table, node);
    const picture = find(tr.doc, (one) => one === node || one.eq(node));
    if (picture !== null) goUnder(tr, picture);
    editor.view.dispatch(tr.scrollIntoView());
  },
  update(sketchId, drawingId) {
    if (editor.isDestroyed) return;
    const { tr, doc } = editor.state;
    doc.descendants((node, pos) => {
      if (!isPicture(node) || node.attrs.sketchId !== sketchId) return;
      const at = tr.mapping.map(pos);
      if (drawingId) tr.setNodeMarkup(at, undefined, { ...node.attrs, drawingId });
      else tr.delete(at, at + node.nodeSize);
    });
    // Undo goes back over what they did, and a new picture is the doing of Fairuz.
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false));
  },
  placeUnder(sketchId) {
    if (editor.isDestroyed) return;
    const { tr, doc } = editor.state;
    const picture = find(doc, (node) => node.attrs.sketchId === sketchId);
    if (picture !== null) editor.view.dispatch(goUnder(tr, picture).setMeta('addToHistory', false));
  },
  focus() {
    if (editor.isDestroyed) return;
    const { tr, selection } = editor.state;
    // An answer that begins with a picture opens with that selected.
    if (selection instanceof NodeSelection && isPicture(selection.node)) {
      editor.view.dispatch(goUnder(tr, selection.from).setMeta('addToHistory', false));
    }
    editor.view.focus();
  },
  goOn() {
    if (editor.isDestroyed) return;
    this.focus();
    editor.view.dispatch(editor.state.tr.scrollIntoView());
  },
});
