import { type Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { describe, expect, it } from 'vite-plus/test';
import { cursorAfter, insertItems, removeAttachments, typeAfter } from './field-attachments.ts';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    codeBlock: { group: 'block', content: 'text*', code: true },
    text: { group: 'inline' },
    attachment: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { kind: {}, id: {}, itemId: { default: null }, label: {} },
      leafText: (node) => `<${node.attrs.id}>`,
    },
  },
});

const token = (id: string) =>
  schema.nodes.attachment!.create({ kind: 'capture', id, label: 'p. 1' });
const paragraph = (...content: (string | ProseMirrorNode)[]) =>
  schema.nodes.paragraph!.create(
    null,
    content.map((part) => (typeof part === 'string' ? schema.text(part) : part)),
  );

/** The parts of an editor these functions use, without a page to draw in. */
function editorWith(block: ProseMirrorNode, cursor: number) {
  const doc = schema.nodes.doc!.create(null, block);
  const editor = {
    isDestroyed: false,
    state: EditorState.create({ doc, selection: TextSelection.create(doc, cursor) }),
    view: {
      dispatch: (tr: Transaction) => {
        editor.state = editor.state.apply(tr);
      },
    },
  };
  return editor as typeof editor & Editor;
}

const lines = (doc: ProseMirrorNode) => {
  const out: string[] = [];
  doc.forEach((block) => out.push(block.textContent));
  return out;
};
const attach = (id: string) => ({ ref: { kind: 'capture' as const, id }, label: 'p. 1' });

describe('attachments in the text', () => {
  it('go in at the cursor like words, and typing goes on after them', () => {
    const editor = editorWith(paragraph('Why is this?'), 7);
    insertItems(editor, [attach('a')], true);
    expect(lines(editor.state.doc)).toEqual(['Why is <a> this?']);

    const empty = editorWith(paragraph(), 1);
    insertItems(empty, [attach('a'), attach('b')], true);
    expect(lines(empty.state.doc)).toEqual(['<a> <b> ']);
    expect(empty.state.selection.from).toBe(empty.state.doc.content.size - 1);
  });

  it('go at the end when the learner is not writing', () => {
    const editor = editorWith(paragraph('Why?'), 1);
    insertItems(editor, [attach('a')], false);
    expect(lines(editor.state.doc)).toEqual(['Why? <a> ']);
  });

  it('go after a code block, not inside it', () => {
    const editor = editorWith(schema.nodes.codeBlock!.create(null, schema.text('x = 1')), 3);
    insertItems(editor, [attach('a')], true);
    expect(lines(editor.state.doc)).toEqual(['x = 1', '<a> ']);
  });

  it('are kept when something is typed on a selected one', () => {
    const { state } = editorWith(paragraph(token('a')), 1);
    expect(lines(typeAfter(state.tr, 2, 'w').doc)).toEqual(['<a> w']);
    expect(lines(typeAfter(state.tr, 2, '?').doc)).toEqual(['<a>?']);
    const spaced = editorWith(paragraph(token('a'), ' then'), 1).state;
    expect(lines(typeAfter(spaced.tr, 2, 'w').doc)).toEqual(['<a> wthen']);
  });

  it('leave the text when they can no longer be sent', () => {
    const editor = editorWith(paragraph(token('a'), ' and ', token('b'), ' too'), 1);
    removeAttachments(editor, (ref) => ref.id === 'a');
    expect(lines(editor.state.doc)).toEqual([' and <b> too']);
  });

  it('leave a quiz question in words when the message turns to another one', () => {
    const question = (itemId: string) =>
      schema.nodes.attachment!.create({ kind: 'quiz', id: 'art', itemId, label: `Q ${itemId}` });
    const editor = editorWith(paragraph('Is ', question('q1'), ' like ', question('q2'), '?'), 1);
    removeAttachments(editor, (ref) => ref.itemId === 'q1');
    expect(lines(editor.state.doc)).toEqual(['Is Q q1 like <art>?']);

    // Without a word of theirs it makes way for the other one.
    const alone = editorWith(paragraph(question('q1'), ' ', question('q2')), 1);
    removeAttachments(alone, (ref) => ref.itemId === 'q1');
    expect(lines(alone.state.doc)).toEqual([' <art>']);
  });

  it('leave the cursor where the next word starts, for an accent or an input method', () => {
    const { state } = editorWith(paragraph(token('a')), 1);
    const alone = cursorAfter(state.tr, 2);
    expect(lines(alone.doc)).toEqual(['<a> ']);
    expect(alone.selection.from).toBe(3);
    const spaced = cursorAfter(editorWith(paragraph(token('a'), ' then'), 1).state.tr, 2);
    expect(lines(spaced.doc)).toEqual(['<a> then']);
    expect(spaced.selection.from).toBe(3);
  });
});
