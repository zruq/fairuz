// @vitest-environment jsdom
import { Editor, EditorContent } from '@tiptap/react';
import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { layNothingOut, setUpWindow, settle, show } from '../../../plugins/testing/window.tsx';
import { insertInlineMath } from '../note-blocks.ts';
import { NoteEditor } from '../note-editor.tsx';
import { NOTE_CONTENT_EXTENSIONS } from '../note-extensions.ts';

setUpWindow();
beforeEach(() => {
  layNothingOut();
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  // Which jsdom does not have either: what is written for a key goes the way of what is typed.
  document.execCommand = (_name, _ui, text = '') => {
    const area = source()!;
    const { selectionStart: start, selectionEnd: end, value } = area;
    write(area, value.slice(0, start) + text + value.slice(end), start + text.length);
    return true;
  };
});

const source = () => document.querySelector<HTMLTextAreaElement>('[data-formula-editing] textarea');

function write(area: HTMLTextAreaElement, latex: string, caret: number) {
  // React leaves out a change it knows of already, which `value` tells it.
  Reflect.set(HTMLTextAreaElement.prototype, 'value', latex, area);
  area.setSelectionRange(caret, caret);
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

const type = (latex: string, caret = latex.length) => settle(() => write(source()!, latex, caret));

const press = (key: string, more: KeyboardEventInit = {}) =>
  settle(() => {
    source()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
  });

/** Somewhere else on the page. */
const pointer = (name: 'pointerdown' | 'pointerup') =>
  document.body.dispatchEvent(new MouseEvent(name, { bubbles: true, button: 0 }));

/** An editor with this text in it, and what its formulas are. */
async function open(content: string) {
  const editor = new Editor({ extensions: NOTE_CONTENT_EXTENSIONS, content });
  await show([], <EditorContent editor={editor} />);
  await settle();
  return {
    editor,
    formulas: () => {
      const found: string[] = [];
      editor.state.doc.descendants((node) => {
        if (node.type.name.endsWith('Math')) found.push(node.attrs.latex);
      });
      return found;
    },
    click: () =>
      settle(() => document.querySelector<HTMLButtonElement>('[data-formula] > button')!.click()),
    undo: () => settle(() => editor.commands.undo()),
    redo: () => settle(() => editor.commands.redo()),
  };
}

const inText = (latex: string) => `<p>so <span data-inline-math data-latex="${latex}"></span></p>`;
/** jsdom has no popovers, so only the source of a formula like this can take the focus there. */
const onItsOwn = (latex: string) => `<div data-block-math data-latex="${latex}"></div><p>so</p>`;

it('undoes and redoes a new formula as a whole', async () => {
  const { editor, formulas, undo, redo } = await open('<p>so </p>');
  await settle(() => insertInlineMath(editor));
  await type('x');
  await type('x^');
  await press('Enter');
  expect(formulas()).toEqual(['x^{}']);
  await undo();
  expect(formulas()).toEqual([]);
  await redo();
  expect(formulas()).toEqual(['x^{}']);
  expect(source()).toBeNull();
});

it('undoes a change of a formula in one step', async () => {
  const { formulas, click, undo, redo } = await open(inText('a'));
  await click();
  await type('a+');
  await type('a+b');
  await press('Enter');
  expect(formulas()).toEqual(['a+b']);
  await undo();
  expect(formulas()).toEqual(['a']);
  await redo();
  expect(formulas()).toEqual(['a+b']);
});

it('leaves no trace of a new formula that nothing was written in', async () => {
  const { editor, formulas, undo, redo } = await open('<p>so </p>');
  await settle(() => insertInlineMath(editor));
  await press('Escape');
  expect(formulas()).toEqual([]);
  await undo();
  await redo();
  expect(formulas()).toEqual([]);
  expect(source()).toBeNull();
});

it('puts back with Escape what was there, and has what was written for undo', async () => {
  const { editor, formulas, click, undo, redo } = await open(inText('a'));
  await click();
  await type('b');
  await press('Escape');
  expect(formulas()).toEqual(['a']);
  await undo();
  expect(formulas()).toEqual(['b']);
  await undo();
  expect(formulas()).toEqual(['a']);
  await redo();
  expect(formulas()).toEqual(['b']);
  await redo();
  expect(formulas()).toEqual(['a']);
  // Nothing was written: there is nothing to come back to.
  await click();
  await type('');
  await press('Escape');
  await undo();
  expect(formulas()).toEqual(['b']);
  await redo();
  await settle(() => editor.commands.focus('start'));
  await settle(() => insertInlineMath(editor));
  await type('new');
  await press('Escape');
  expect(formulas()).toEqual(['a']);
  await undo();
  expect(formulas()).toEqual(['new', 'a']);
  await undo();
  expect(formulas()).toEqual(['a']);
});

it('brings back with undo what was emptied', async () => {
  const { formulas, click, undo } = await open(inText('a'));
  await click();
  await type('');
  await press('Enter');
  expect(formulas()).toEqual([]);
  await undo();
  expect(formulas()).toEqual(['a']);
});

it('leaves the line of an equation that was given up', async () => {
  const { editor, click, undo } = await open(onItsOwn('a'));
  await click();
  await type('');
  await press('Enter');
  expect(editor.getText({ blockSeparator: '|' })).toBe('|so');
  expect(editor.state.selection.from).toBe(1);
  await undo();
  expect(editor.getHTML()).toContain('data-latex="a"');
});

it('shows the source of a formula that KaTeX throws on, and opens it', async () => {
  const latex = '\\begin{array}{{cc}} a & b \\end{array}';
  const { formulas, click } = await open(onItsOwn(latex));
  expect(document.querySelector('[data-formula]')!.textContent).toBe(latex);
  await click();
  await type('\\begin{array}{cc} a & b \\end{array}');
  await press('Enter', { ctrlKey: true });
  expect(formulas()).toEqual(['\\begin{array}{cc} a & b \\end{array}']);
  expect(document.querySelector('[data-formula] .katex')).not.toBeNull();
});

it('leaves a formula alone that was only opened', async () => {
  const { formulas, click } = await open(inText('\\frac{a}{b'));
  await click();
  await press('Enter');
  expect(formulas()).toEqual(['\\frac{a}{b']);
});

it('saves a \\ in front of something as it was written', async () => {
  const { formulas, click } = await open(inText('a'));
  for (const [latex, caret] of [
    ['50\\% + x', 3],
    ['\\|x\\|', 4],
    ['\\{a\\}', 4],
  ] as const) {
    await click();
    await type(latex, caret);
    expect(formulas()).toEqual([latex]);
    // The list of commands, where there is one, takes the first.
    if (document.querySelector('[role="listbox"]')) await press('Escape');
    await press('Enter');
    expect(source()).toBeNull();
    expect(formulas()).toEqual([latex]);
  }
});

it('takes a command that is complete with Enter, and not one that begins like it', async () => {
  const { formulas, click } = await open(inText('a'));
  const enter = async (latex: string) => {
    await click();
    await type(latex);
    await press('Enter');
    if (source()) await press('Enter');
    return formulas()[0];
  };
  expect(await enter('x \\in')).toBe('x \\in');
  expect(await enter('x \\in \\R')).toBe('x \\in \\R');
  expect(await enter('a \\lt')).toBe('a \\lt');
  expect(await enter('\\al')).toBe('\\alpha');
  // One that is chosen is taken.
  await click();
  await type('a \\lt');
  await press('ArrowDown');
  await press('Enter');
  expect(formulas()).not.toEqual(['a \\lt']);
});

it('has what is written in the text at once, also when the window has lost the focus', async () => {
  const { formulas, click } = await open(onItsOwn('a'));
  await click();
  await type('a+\\sqrt{b');
  expect(document.activeElement).toBe(source());
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await settle(() => source()!.blur());
  expect(formulas()).toEqual(['a+\\sqrt{b}']);
  expect(source()).not.toBeNull();
});

it('stays where it is until a click elsewhere is over', async () => {
  const { formulas, click } = await open(onItsOwn('a'));
  await click();
  await type('b');
  await settle(() => {
    pointer('pointerdown');
    source()!.blur();
  });
  expect(source()).not.toBeNull();
  expect(formulas()).toEqual(['b']);
  await settle(() => pointer('pointerup'));
  expect(source()).toBeNull();
});

it('is taken back by an undo button that is pressed while it is open', async () => {
  const { formulas, click, undo } = await open(onItsOwn('a'));
  await click();
  await type('b');
  await settle(() => pointer('pointerdown'));
  await undo();
  await settle(() => {
    pointer('pointerup');
    source()!.blur();
  });
  expect(source()).toBeNull();
  expect(formulas()).toEqual(['a']);
});

it('goes back with Escape to what was there, also after something else was pressed', async () => {
  const { formulas, click, undo } = await open(inText('a'));
  await click();
  await type('b');
  await settle(() => pointer('pointerdown'));
  await press('Escape');
  expect(formulas()).toEqual(['a']);
  await undo();
  expect(formulas()).toEqual(['b']);
});

it('keeps its keys to itself in the note of a highlight', async () => {
  const onEscape = vi.fn();
  const onSubmit = vi.fn();
  const saves: { markdown: string; byLearner: boolean }[] = [];
  await show(
    [],
    <NoteEditor
      variant="compact"
      notePageId="np_1"
      initialContent={null}
      initialMarkdown="so $a$"
      resources={[]}
      onSave={async (snapshot) => void saves.push(snapshot)}
      onEscape={onEscape}
      onSubmit={onSubmit}
      onJumpToPage={() => undefined}
      onUploadImage={() => new Promise(() => {})}
      resolveDrawingUrl={() => null}
      resolveCropUrl={() => null}
    />,
  );
  const click = () =>
    settle(() => document.querySelector<HTMLButtonElement>('[data-formula] > button')!.click());
  await settle();
  await click();
  await type('b');
  await press('Escape');
  await click();
  await type('c');
  await press('Enter', { ctrlKey: true });
  expect(source()).toBeNull();
  expect(onEscape).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
  await act(() => new Promise((done) => setTimeout(done, 900)));
  expect(saves.at(-1)).toMatchObject({ markdown: 'so $c$', byLearner: true });
});
