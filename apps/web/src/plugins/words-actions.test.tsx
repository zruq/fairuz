// @vitest-environment jsdom
import type { TextMenu } from '@fairuz/contracts';
import type { AnyPassage, PassageViewProps } from 'fairuz';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { FileIcon } from '../components/ui/icons.tsx';
import { TextContextMenu } from '../components/ui/text-menu.tsx';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { queryKeys } from '../state/query-keys.ts';
import { followTextMenu, useTextMenu } from '../state/text-menu.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import type { Plugin } from './plugin.ts';
import { notable } from './testing/deck.tsx';
import { setUpWindow, settle, show } from './testing/window.tsx';
import { WordsActions } from './words-actions.tsx';

/** What plugins do with words outside of files, from the menu of a right click. */

/** None on a page over the whole window, which may show words of any project. */
let projectId: string | undefined;
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const words = (message: string) => ({ id: message, message });
const WALL = {
  text: 'wall',
  sentences: 'The cell has a wall.',
  projectId: 'p',
  file: null,
  page: null,
  pageName: null,
};

let lastClose: (() => void) | undefined;
function Explain({ passage, tutor, close }: PassageViewProps<AnyPassage>) {
  lastClose = close;
  return (
    <>
      <p>{`${passage.text}, ${passage.file ? passage.page : 'no page'}`}</p>
      <button type="button" onClick={() => void tutor.sendToChat('A wall')}>
        Send
      </button>
      <button type="button" onClick={close}>
        Finish
      </button>
    </>
  );
}

const run = vi.fn(async (_passage: AnyPassage): Promise<void> => undefined);
const withButtons: Plugin = {
  ...notable,
  selection: {
    card: { label: words('Make a card'), icon: FileIcon, alsoIn: ['replies'], action: { run } },
    save: {
      label: words('Save word'),
      done: words('Saved'),
      icon: FileIcon,
      alsoIn: ['menu'],
      action: { run },
    },
    explain: {
      label: words('Explain it'),
      icon: FileIcon,
      alsoIn: ['menu'],
      action: { View: Explain },
    },
  },
};
setUpWindow([withButtons]);

/** A right click, as the shell tells it. */
let rightClick: (menu: TextMenu) => void;
beforeEach(() => {
  projectId = 'p';
  Element.prototype.scrollIntoView = () => undefined;
  run.mockClear();
  useTextMenu.setState({ clicked: null });
  followTextMenu({ onOpen: (listener) => void (rightClick = listener) });
});

const page = () => (
  <>
    <div data-words="">
      <p>The cell has a wall. It is thick.</p>
    </div>
    <WordsActions projectId={projectId} />
    <TextContextMenu />
  </>
);
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const labels = () => rows().map((row) => row.textContent);
async function clickOnWall() {
  const text = document.querySelector('[data-words] p')!.firstChild!;
  document.getSelection()!.setBaseAndExtent(text, 15, text, 19);
  await settle(() =>
    rightClick({
      misspelling: null,
      link: null,
      picture: null,
      isField: false,
      can: ['copy'],
      x: 20,
      y: 20,
      isByKeyboard: false,
    }),
  );
}
const pick = (label: string) =>
  settle(() =>
    rows()
      .find((row) => row.textContent === label)!
      .click(),
  );

it('offers the buttons that say so, and gives them the words without a file', async () => {
  await show([], page());
  await clickOnWall();
  expect(labels()).toEqual(['Copy', 'Save word', 'Explain it']);
  expect(run).not.toHaveBeenCalled();
  await pick('Save word');
  expect(run.mock.calls).toEqual([[WALL]]);
  expect(labels()).toEqual(['Copy', 'Saved', 'Explain it']);
});

it('says when it failed, and whose it is', async () => {
  await show([], page());
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  run.mockRejectedValueOnce(new Error('No room.'));
  await clickOnWall();
  await pick('Save word');
  expect(workbenchStore.getState().globalError).toContain('Decks');
  expect(rows()).toEqual([]);
  said.mockRestore();
});

it('opens a small view, which can send to the chat, until it is closed', async () => {
  const t = await show([], page());
  await clickOnWall();
  await pick('Explain it');
  expect(rows()).toEqual([]);
  const card = () => document.querySelector('[role="dialog"]');
  expect(card()?.getAttribute('aria-label')).toBe('Explain it');
  expect(card()?.textContent).toContain('wall, no page');
  await t.press('Send');
  const reports = Object.values(workbenchStore.getState().composerReports).flat();
  expect(reports.at(-1)).toMatchObject({
    pluginId: 'flashcards',
    about: 'excerpt',
    text: 'A wall',
  });
  await t.press('Finish');
  await vi.waitFor(() => expect(card()).toBeNull());
});

it('is not closed by a view that was open before it', async () => {
  await show([], page());
  await clickOnWall();
  await pick('Explain it');
  const closeFirst = lastClose!;
  await settle(closeFirst);
  await clickOnWall();
  await pick('Explain it');
  await settle(closeFirst);
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});

it('does not come back with the project it was opened in', async () => {
  const t = await show([], page());
  const goTo = (id: string) => {
    projectId = id;
    return t.render(page());
  };
  await clickOnWall();
  await pick('Explain it');
  const card = () => document.querySelector('[role="dialog"]');
  expect(card()).not.toBeNull();
  await goTo('other');
  await vi.waitFor(() => expect(card()).toBeNull());
  await goTo('p');
  expect(card()).toBeNull();
});

it('is not there while the plugin is off, or without a project', async () => {
  const t = await show([], page());
  await settle(() =>
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      plugins: { flashcards: false },
    }),
  );
  await clickOnWall();
  expect(labels()).toEqual(['Copy']);
  await settle(() => {
    useTextMenu.setState({ clicked: null });
    t.cache.setQueryData(queryKeys.settings, DEFAULT_APP_SETTINGS);
  });
  await clickOnWall();
  expect(labels()).toContain('Save word');
  projectId = undefined;
  await t.render(page());
  await settle(() => useTextMenu.setState({ clicked: null }));
  await clickOnWall();
  expect(labels()).toEqual(['Copy']);
});
