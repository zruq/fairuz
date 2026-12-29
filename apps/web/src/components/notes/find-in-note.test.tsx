// @vitest-environment jsdom
import type { Editor, JSONContent } from '@tiptap/react';
import { useRef } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { showMatches } from '../../lib/text-matches.ts';
import {
  layNothingOut,
  settle,
  setUpWindow,
  show,
  tintsOf,
} from '../../plugins/testing/window.tsx';
import { saveAllEditors } from '../../state/autosave.ts';
import { FindBar } from '../pdf/find-bar.tsx';
import { useFindOnScreen } from '../pdf/use-find-on-screen.ts';
import { NoteEditor, type NoteEditorHandle } from './note-editor.tsx';

setUpWindow();
beforeEach(layNothingOut);

const onSave = vi.fn(async () => {});
beforeEach(() => onSave.mockClear());

/** A note with its search, as `NoteStage` has it. */
function Note({ content }: { content: JSONContent[] }) {
  const pane = useRef<HTMLDivElement | null>(null);
  const editor = useRef<NoteEditorHandle | null>(null);
  const find = useFindOnScreen({
    pane,
    textIn: (root) => root.querySelector('[data-words]'),
    onClosed: (shown) => editor.current?.focusAfter(shown),
  });
  return (
    <div ref={pane} data-has-find onKeyDown={find.onKeyDown}>
      {find.bar ? <FindBar label="Find in this note" {...find.bar} /> : null}
      <NoteEditor
        ref={editor}
        projectId="p"
        notePageId="np_1"
        initialContent={JSON.stringify({ type: 'doc', content })}
        initialMarkdown=""
        resources={[]}
        onSave={onSave}
        onJumpToPage={() => {}}
        onUploadImage={() => new Promise(() => {})}
        resolveDrawingUrl={() => null}
        resolveCropUrl={() => null}
      />
    </div>
  );
}

const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

async function open(...content: JSONContent[]) {
  await show([], <Note content={content} />);
  await settle();
  const dom = document.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!;
  const field = () => document.querySelector<HTMLInputElement>('[role="searchbox"]');
  const press = (on: Element, key: string, more: KeyboardEventInit = {}) =>
    settle(() => {
      on.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }),
      );
    });
  return {
    editor: dom.editor,
    dom,
    field,
    press,
    find: async (words: string) => {
      await press(document.body, 'f', { code: 'KeyF', ctrlKey: true });
      if (words) {
        await settle(() => {
          Reflect.set(HTMLInputElement.prototype, 'value', words, field()!);
          field()!.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
    },
    count: () => document.querySelector('[role="status"]')?.textContent,
    /** The text on both sides of the caret, in its paragraph. */
    caret: () => {
      const { $from, empty } = dom.editor.state.selection;
      const { parent, parentOffset } = $from;
      if (!empty) return 'something is selected';
      return `${parent.textBetween(0, parentOffset, '', '▢')}|${parent.textBetween(parentOffset, parent.content.size, '', '▢')}`;
    },
  };
}

it('leaves the note as it is, and the caret where the match is', async () => {
  const t = await open(paragraph('A cell.'), paragraph('Its Cell wall and cells.'));
  const before = JSON.stringify(t.editor.getJSON());
  const html = t.dom.innerHTML;
  await t.find('cell');
  expect(document.activeElement).toBe(t.field());
  expect(t.count()).toBe('1 of 3');
  await t.press(t.field()!, 'Enter');
  expect(t.count()).toBe('2 of 3');
  await t.press(t.field()!, 'Enter', { shiftKey: true });
  await t.press(t.field()!, 'Enter', { shiftKey: true });
  expect(t.count()).toBe('3 of 3');
  await t.press(t.field()!, 'Enter', { shiftKey: true });
  expect([t.dom.innerHTML, JSON.stringify(t.editor.getJSON())]).toEqual([html, before]);
  expect(t.editor.can().undo()).toBe(false);

  await t.press(t.field()!, 'Escape');
  expect(t.field()).toBeNull();
  expect(tintsOf('found')).toEqual([]);
  expect(t.caret()).toBe('Its Cell| wall and cells.');
  expect(document.activeElement).toBe(t.dom);
  // Whatever would be saved in a moment.
  await settle(saveAllEditors);
  expect(onSave).not.toHaveBeenCalled();
});

it('opens with what is selected, on that very match', async () => {
  const t = await open(paragraph('One cell.'), paragraph('Two cells.'));
  await settle(() => t.editor.view.focus());
  const text = t.dom.children[1]!.firstChild!;
  await settle(() => document.getSelection()!.setBaseAndExtent(text, 4, text, 8));
  await t.find('');
  expect(t.field()!.value).toBe('cell');
  expect(t.count()).toBe('2 of 2');
});

it('follows what is written with the search open, and leaves the caret there', async () => {
  const t = await open(paragraph('A cell.'), paragraph('And more.'));
  await t.find('cell');
  await settle(() => {
    t.editor.view.focus();
    t.editor.commands.setTextSelection(t.editor.state.doc.content.size - 1);
  });
  await settle(() => t.editor.view.dispatch(t.editor.state.tr.insertText(' A cell')));
  expect(t.count()).toBe('1 of 2');
  // To look for something else, and then not.
  await t.find('');
  expect(document.activeElement).toBe(t.field());
  await t.press(t.field()!, 'Escape');
  expect(t.caret()).toBe('And more. A cell|');
  await t.find('cell');
  await settle(() => t.editor.view.focus());
  await t.press(t.dom, 'Escape');
  expect(t.field()).toBeNull();
  expect(t.caret()).toBe('And more. A cell|');
});

it('goes on after a formula or a diagram, not over it, and into a caption', async () => {
  const t = await open(
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'With ' },
        { type: 'inlineMath', attrs: { latex: '\\lambda' } },
        { type: 'text', text: ' and ' },
        { type: 'resourceMention', attrs: { kind: 'note', id: 'n', label: 'Sheet nine' } },
        { type: 'text', text: '.' },
      ],
    },
    { type: 'blockMath', attrs: { latex: '\\mu = 1' } },
    { type: 'noteImage', attrs: { caption: 'A stained root' } },
    paragraph('The end.'),
  );
  await t.find('λ');
  await t.press(t.field()!, 'Escape');
  expect(t.caret()).toBe('With ▢| and ▢.');
  await t.find('sheet');
  await t.press(t.field()!, 'Escape');
  expect(t.caret()).toBe('With ▢ and ▢|.');
  await t.find('μ=');
  await t.press(t.field()!, 'Escape');
  expect(t.caret()).toBe('|The end.');
  await t.find('stain');
  expect(t.count()).toBe('1 of 1');
  await t.press(t.field()!, 'Escape');
  const caption = document.querySelector<HTMLInputElement>('figcaption input')!;
  expect(document.activeElement).toBe(caption);
  expect([caption.selectionStart, caption.selectionEnd]).toEqual([7, 7]);
  // From the caption, which keeps other keys to itself.
  await t.press(caption, 'f', { code: 'KeyF', ctrlKey: true });
  expect(document.activeElement).toBe(t.field());
  // What the note shows besides its words.
  await t.find('image');
  expect(t.count()).toBe('No matches');
});

it('opens empty on a picture that was clicked, and no menu after a word with a slash', async () => {
  const t = await open(paragraph('See /code'), {
    type: 'noteImage',
    attrs: { caption: 'A stained root' },
  });
  await settle(() => {
    t.editor.view.focus();
    t.editor.commands.setNodeSelection(t.editor.state.doc.child(0).nodeSize);
  });
  await t.find('');
  expect(t.field()!.value).toBe('');
  await t.find('code');
  await t.press(t.field()!, 'Escape');
  expect(t.caret()).toBe('See /code|');
  expect(document.querySelector('[role="listbox"]')).toBeNull();
});

it('leaves the caret where somebody writes in a caption', async () => {
  await open({ type: 'noteImage', attrs: { caption: 'one two' } });
  const caption = document.querySelector<HTMLInputElement>('figcaption input')!;
  caption.focus();
  for (const [words, at] of [
    ['onea two', 4],
    ['oneab two', 5],
  ] as const) {
    await settle(() => {
      Reflect.set(HTMLInputElement.prototype, 'value', words, caption);
      caption.setSelectionRange(at, at);
      caption.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([caption.value, caption.selectionStart]).toEqual([words, at]);
  }
});

it('ends the tint of a result that was opened, and leaves one in another note', async () => {
  const t = await open(paragraph('A cell.'));
  const other = document.body.appendChild(document.createElement('p'));
  other.textContent = 'cell';
  showMatches(other, 'cell');
  await t.find('cell');
  expect(tintsOf('search-match').map(String)).toEqual(['cell']);
  showMatches(t.dom, 'cell');
  await t.find('');
  expect(tintsOf('search-match')).toEqual([]);
  other.remove();
});
