import type { AttachmentRef } from '@fairuz/contracts';
import { isAttachmentKind, isMentionKind } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import type { FieldAttachments } from './rich-field.tsx';

const WORD_START = /^[\p{L}\p{N}(]/u;
const SPACE_END = /\s$/u;

/** An item named in the text: an attachment or a mention. */
export const isMessageItem = (node: ProseMirrorNode) =>
  node.type.name === 'attachment' || node.type.name === 'resourceMention';

/** Shows the items among selected words as selected: the browser tints only the words. */
export const ItemsInSelection = Extension.create({
  name: 'itemsInSelection',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        decorations: ({ doc, selection }) => {
          if (selection.empty || selection instanceof NodeSelection) return null;
          const items: Decoration[] = [];
          doc.nodesBetween(selection.from, selection.to, (node, pos) => {
            if (!isMessageItem(node)) return;
            items.push(
              Decoration.node(pos, pos + node.nodeSize, { class: 'fairuz-item-in-selection' }),
            );
          });
          return DecorationSet.create(doc, items);
        },
      },
    }),
  ],
});

/** Puts the cursor where the word after an item starts. */
export function cursorAfter(tr: Transaction, pos: number): Transaction {
  const next = tr.doc.resolve(pos).nodeAfter;
  if (!(next?.isText && /^\s/u.test(next.text ?? ''))) tr.insertText(' ', pos);
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1));
}

/** Types after an item, as a new word unless it is punctuation. */
export function typeAfter(tr: Transaction, pos: number, text: string): Transaction {
  const at = WORD_START.test(text)
    ? cursorAfter(tr, pos)
    : tr.setSelection(TextSelection.create(tr.doc, pos));
  return at.insertText(text).scrollIntoView();
}

/**
 * Puts attachments and items of the project in the text like words, with the spaces a word needs.
 * They go after what is selected, never over it, and outside code, which holds text alone.
 */
export function insertItems(
  editor: Editor,
  items: Parameters<FieldAttachments['insert']>[0],
  atCursor: boolean,
): void {
  if (items.length === 0 || editor.isDestroyed) return;
  const { schema, tr } = editor.state;
  const type = schema.nodes.attachment;
  if (!type) return;

  let pos = atCursor ? tr.selection.to : Selection.atEnd(tr.doc).to;
  const { parent, depth } = tr.doc.resolve(pos);
  if (!parent.inlineContent || !parent.type.contentMatch.matchType(type)) {
    const after = depth > 0 ? tr.doc.resolve(pos).after(1) : tr.doc.content.size;
    tr.insert(after, schema.nodes.paragraph!.create());
    pos = after + 1;
  }

  const $pos = tr.doc.resolve(pos);
  const before = $pos.nodeBefore;
  const next = $pos.nodeAfter;
  const nodes: ProseMirrorNode[] = [];
  if (before && !(before.isText && SPACE_END.test(before.text ?? ''))) nodes.push(schema.text(' '));
  items.forEach(({ ref, label }, i) => {
    if (i > 0) nodes.push(schema.text(' '));
    const kind = isMentionKind(ref.kind) ? schema.nodes.resourceMention! : type;
    nodes.push(kind.create({ ...ref, label }));
  });
  // What is typed next is a new word; a mark already there stays against the attachment.
  if (!next || !next.isText || WORD_START.test(next.text ?? '')) nodes.push(schema.text(' '));
  tr.insert(pos, nodes);
  const end = pos + nodes.reduce((size, node) => size + node.nodeSize, 0);
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1)).scrollIntoView();
  editor.view.dispatch(tr);
}

/**
 * Takes out attachments that can no longer be sent. Undo does not bring them back. A message is
 * about one quiz at most: another one stays as words where a sentence was written around it.
 */
export function removeAttachments(editor: Editor, gone: (ref: AttachmentRef) => boolean): void {
  if (editor.isDestroyed) return;
  const { tr, doc } = editor.state;
  const hasWords = doc.textBetween(0, doc.content.size, ' ', () => '').trim() !== '';
  doc.descendants((node, pos) => {
    if (node.type.name !== 'attachment') return;
    const { kind, id, itemId, text, label } = node.attrs;
    const ref = isAttachmentKind(kind)
      ? {
          kind,
          id: String(id),
          itemId: itemId ? String(itemId) : undefined,
          text: text ? String(text) : undefined,
        }
      : null;
    if (ref && !gone(ref)) return;
    const [from, to] = [tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize)];
    if (ref?.kind === 'quiz' && label && hasWords)
      tr.replaceWith(from, to, editor.state.schema.text(String(label)));
    else tr.delete(from, to);
  });
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false));
}
