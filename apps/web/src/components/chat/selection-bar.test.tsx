// @vitest-environment jsdom
import type { AnyPassage, PassageViewProps } from 'fairuz';
import { useRef } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { Plugin } from '../../plugins/plugin.ts';
import { notable } from '../../plugins/testing/deck.tsx';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { WordsActions } from '../../plugins/words-actions.tsx';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { FileIcon } from '../ui/icons.tsx';
import { SelectionBar } from './selection-bar.tsx';

/** What plugins add to the bar over selected words of a reply. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const words = (message: string) => ({ id: message, message });
const run = vi.fn(async (_passage: AnyPassage): Promise<void> => undefined);
const Explain = ({ passage, close }: PassageViewProps<AnyPassage>) => (
  <>
    <p>About {passage.text}</p>
    <button type="button" onClick={close}>
      Finish
    </button>
  </>
);
const withButtons: Plugin = {
  ...notable,
  selection: {
    file: { label: words('Only in files'), icon: FileIcon, alsoIn: [], action: { run } },
    menu: { label: words('Only in the menu'), icon: FileIcon, alsoIn: ['menu'], action: { run } },
    save: {
      label: words('Save word'),
      done: words('Saved'),
      icon: FileIcon,
      alsoIn: ['replies'],
      action: { run },
    },
    explain: {
      label: words('Explain it'),
      icon: FileIcon,
      alsoIn: ['menu', 'replies'],
      action: { View: Explain },
    },
  },
};
setUpWindow([withButtons]);
beforeEach(() => {
  layNothingOut();
  run.mockClear();
});

function Chat() {
  const chat = useRef<HTMLDivElement>(null);
  const nothing = () => undefined;
  return (
    <div ref={chat}>
      <div data-words="">
        <p>The cell has a wall. It is thick.</p>
      </div>
      <SelectionBar
        projectId="p"
        selection={{ messageId: 'm', markdown: 'wall', text: 'wall' }}
        chat={chat}
        box={chat}
        busy={false}
        noteTargets={[]}
        onQuote={nothing}
        onSideChat={nothing}
        onCopyToNote={nothing}
      />
      <WordsActions projectId="p" />
    </div>
  );
}
function selectWall() {
  const text = document.querySelector('[data-words] p')!.firstChild!;
  document.getSelection()!.setBaseAndExtent(text, 15, text, 19);
}
const bar = () => document.querySelector('[role="toolbar"]');

it('has the buttons that ask to be there, and gives them the words without a file', async () => {
  const t = await show([], <Chat />);
  expect(bar()!.textContent).toBe('Add to chatAsk in side chatSave wordExplain it');
  expect(run).not.toHaveBeenCalled();
  selectWall();
  await t.press('Save word');
  expect(run.mock.calls).toEqual([
    [
      {
        text: 'wall',
        sentences: 'The cell has a wall.',
        projectId: 'p',
        file: null,
        page: null,
        pageName: null,
      },
    ],
  ]);
  expect(t.button('Saved')).toBeDefined();
});

it('makes room for the small view of a button', async () => {
  const t = await show([], <Chat />);
  selectWall();
  await t.press('Explain it');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('About wall');
  expect(bar()).toBeNull();
  await t.press('Finish');
  await vi.waitFor(() => expect(bar()).not.toBeNull());
});

it('leaves out the words of its buttons where there is no room for them', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
  const needed = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(420);
  const t = await show([], <Chat />);
  // The chat is there before anything can be selected in it.
  await t.render(<Chat />);
  expect(bar()!.hasAttribute('data-tight')).toBe(true);
  // The same bar, once there is room.
  needed.mockReturnValue(300);
  await t.render(<Chat />);
  expect(bar()!.hasAttribute('data-tight')).toBe(false);
  width.mockRestore();
  needed.mockRestore();
});

it('has none of a plugin that is off', async () => {
  const t = await show([], <Chat />);
  await settle(() =>
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      plugins: { flashcards: false },
    }),
  );
  expect(bar()!.textContent).toBe('Add to chatAsk in side chat');
});
