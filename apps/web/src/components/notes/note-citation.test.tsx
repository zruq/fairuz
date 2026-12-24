// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vite-plus/test';
import { usePageLabels } from '../../lib/page-names.ts';
import { wordsAt } from '../../lib/words-on-screen.ts';
import { layNothingOut, settle, setUpWindow, show } from '../../plugins/testing/window.tsx';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { NoteEditor } from './note-editor.tsx';

setUpWindow();
beforeEach(layNothingOut);

const note = (
  markdown: string,
  onJumpToPage: (page: number, file?: string | null) => void = () => {},
) => (
  <NoteEditor
    projectId="p"
    notePageId="np_1"
    initialContent={null}
    initialMarkdown={markdown}
    resources={[]}
    onSave={async () => {}}
    onJumpToPage={onJumpToPage}
    onUploadImage={() => new Promise(() => {})}
    resolveDrawingUrl={() => null}
    resolveCropUrl={() => null}
  />
);

it('shows the passage that a page link in a note means', async () => {
  usePageLabels.getState().set([], ['book']);
  const opened: unknown[] = [];
  const t = await show(
    [],
    note(
      'See [p. 5](fairuz-resource:book#page=5 "A list is … of numbers") and [p. 6](fairuz-resource:book#page=6).',
      (page, file) => void opened.push([page, file]),
    ),
  );
  const links = t.host.querySelectorAll<HTMLElement>('[role="link"]');
  await settle(() => links[0]!.click());
  expect(useReaderFocus.getState().passages.book?.text).toEqual({
    firstWords: 'A list is',
    lastWords: 'of numbers',
  });
  await settle(() => links[1]!.click());
  expect(useReaderFocus.getState().passages).toEqual({});
  expect(opened).toEqual([
    [5, 'book'],
    [6, 'book'],
  ]);
});

it('leaves a link in a note to itself: a press on it does not select it to be written over', async () => {
  usePageLabels.getState().set([], ['book']);
  const opened: unknown[] = [];
  const t = await show(
    [],
    note('See [Lemma 2 on $B$, p. 5](fairuz-resource:book#page=5) first.', (page, file) =>
      opened.push([page, file]),
    ),
  );
  const link = t.host.querySelector<HTMLElement>('[role="link"]')!;
  expect(link.querySelector('.katex')).not.toBeNull();
  expect(link.textContent).toMatch(/^Lemma 2 on .*, p\. 5$/);
  const press = (on: Element, event: Event) => settle(() => void on.dispatchEvent(event));
  const enter = { key: 'Enter', bubbles: true, cancelable: true };
  await press(link, new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  await press(link, new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  await press(link, new KeyboardEvent('keydown', enter));
  expect(opened).toEqual([[5, 'book']]);
  expect(link.isConnected).toBe(true);
  expect(link.dataset.selected).toBeUndefined();
});

it('is there to be read, though it is a field: a right click on its words can be for a plugin', async () => {
  const t = await show([], note('The cell has **a wall**. It is thick.'));
  const words = t.host.querySelector('[contenteditable="true"] strong')!;
  document.getSelection()!.selectAllChildren(words);
  expect(wordsAt({ x: 0, y: 0, isField: true, isByKeyboard: false })).toEqual({
    text: 'a wall',
    sentences: 'The cell has a wall.',
  });
});
