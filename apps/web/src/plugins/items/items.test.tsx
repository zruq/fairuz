// @vitest-environment jsdom
import { Editor } from '@tiptap/react';
import { createRef, useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useMentionOptions } from '../../components/chat/chat-field-options.ts';
import { insertItem } from '../../components/notes/note-blocks.ts';
import { NoteEditor, type NoteEditorHandle } from '../../components/notes/note-editor.tsx';
import { NOTE_CONTENT_EXTENSIONS } from '../../components/notes/note-extensions.ts';
import { PluginSwitches } from '../testing/switches.tsx';
import { ProjectSidebar } from '../../components/project-sidebar.tsx';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { WorkbenchDialogsProvider } from '../../components/workbench-dialogs-context.tsx';
import { saveAllEditors } from '../../state/autosave.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import type { ItemData, ItemViewProps, Plugin } from '../plugin.ts';
import { kindsOf, replacePlugins } from '../plugins.ts';
import { carryCards, DECK, notable } from '../testing/deck.tsx';
import { deckItem, layNothingOut, setUpWindow, settle, show } from '../testing/window.tsx';
import { itemLeases } from './item-lease.ts';
import { ItemStage } from './item-stage.tsx';
import { TutorChangeButton } from './tutor-change.tsx';

const PLACE = vi.hoisted(() => ({ pathname: '/', state: {} }));
vi.mock('@tanstack/react-router', () => ({
  useMatches: ({ select }: { select: (matches: object[]) => unknown }) =>
    select([{ pathname: '/' }]),
  useLocation: ({ select = (all) => all }: { select?: (location: object) => unknown } = {}) =>
    select(PLACE),
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ state: { location: { pathname: '/', search: { projectId: 'p' } } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

// jsdom can't open a picture.
vi.mock('../../lib/pictures.ts', () => ({
  pictureFile: async () => ({ fileBase64: 'cG5n', mimeType: 'image/png', width: 1, height: 1 }),
}));

setUpWindow();

/** Cards with a picture, unless there are none. */
const drawn: Plugin = {
  ...notable,
  items: {
    deck: {
      ...notable.items!.deck!,
      toImage: async ({ cards }) => ((cards as string[]).length > 0 ? new Blob(['png']) : null),
    },
  },
};

/** Can take out what the tutor changed and nothing else. */
const keeping: Plugin = {
  ...notable,
  items: { deck: { ...notable.items!.deck!, carryOver: carryCards } },
};

describe('the tab of an item that is only text', () => {
  const { id } = deckItem();

  it('opens it, and saves what changed when the tab closes', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, {
      [id]: '{"cards":["ser"]}',
    });
    expect(t.host.querySelector('[data-testid="deck"]')?.textContent).toContain('ser');
    await t.press('Add a card');
    await t.render(null);
    await settle();
    expect(t.updates).toEqual([
      {
        itemId: id,
        data: '{"cards":["ser","Card 2"]}',
        dataVersion: 1,
        markdown: 'ser\nCard 2',
        imageDrawingId: null,
      },
    ]);
  });

  it('goes to the chat that is open by its name, with the button beside that', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, {
      [id]: '{"cards":["ser"]}',
    });
    workbenchStore.getState().setCurrentChat('p', 'chat');
    await t.press('Add to chat');
    const { takeComposerItems, focusComposer } = workbenchStore.getState();
    expect(takeComposerItems('chat')).toEqual([
      { ref: { kind: 'plugin_item', id }, label: deckItem().title },
    ]);
    focusComposer(null);
    workbenchStore.getState().setCurrentChat(null, null);
  });

  it('only shows it while a note edits it, and starts from what the note saved', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, {
      [id]: '{"cards":["ser"]}',
    });
    let release = () => {};
    await settle(() => {
      release = itemLeases.acquire(id, { id: 'note', label: 'Spanish', release: () => undefined });
    });
    expect(t.host.textContent).toContain('Being edited in “Spanish”');
    expect(t.button('Add a card')!.disabled).toBe(true);

    t.data.set(id, '{"cards":["ser","ir"]}');
    await settle(release);
    await settle();
    expect(t.host.textContent).not.toContain('Being edited');
    expect(t.host.querySelectorAll('li')).toHaveLength(2);
    expect(t.button('Add a card')!.disabled).toBe(false);
  });

  it('closes, saved, when its plugin is turned off, and says so at its address', async () => {
    const page = (
      <>
        <PluginSwitches />
        <ItemStage itemId={id} onClose={() => undefined} />
      </>
    );
    const t = await show([deckItem()], page, { [id]: '{"cards":["ser"]}' });
    await t.press('Add a card');
    await t.press('Decks');
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.host.textContent).toContain('“Decks” is turned off in Settings.');
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2"]}');
    await t.press('Decks');
    expect(t.host.querySelectorAll('li')).toHaveLength(2);
  });

  /** The tutor added “ir”, and the learner a card after that, which is not saved yet. */
  const changedByBoth = async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, {
      [id]: '{"cards":["ser"]}',
    });
    const cards = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
    expect(t.button('Undo Fairuz’s change')).toBeUndefined();
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    await settle();
    await t.press('Add a card');
    expect(cards()).toEqual(['ser', 'ir', 'Card 3']);
    return { ...t, cards };
  };

  it('says first when undoing the tutor’s change takes what was done since', async () => {
    const t = await changedByBoth();
    const question = () => document.querySelector('[role="dialog"]')?.textContent ?? null;
    await t.press('Undo Fairuz’s change');
    expect(question()).toContain('What you did since then goes.');
    await t.press('Leave it as it is');
    expect(question()).toBeNull();
    expect(t.cards()).toEqual(['ser', 'ir', 'Card 3']);

    await t.press('Undo Fairuz’s change');
    await t.press('Undo anyway');
    expect(t.cards()).toEqual(['ser']);
    expect(t.data.get(id)).toBe('{"cards":["ser"]}');
    // All of it comes back. It can't know that nothing was done since, and says what comes too.
    await t.press('Redo Fairuz’s change');
    expect(question()).toContain('The version with the change comes back as it was.');
    await t.press('Redo anyway');
    expect(t.cards()).toEqual(['ser', 'ir', 'Card 3']);
    expect(t.button('Undo Fairuz’s change')).toBeDefined();
  });

  it.each([true, false])('says so when it could not be undone (open: %s)', async (isOpen) => {
    const item = deckItem({ tutorChange: 'in' });
    const setTutorChange = () => Promise.reject(new Error('This version is no longer kept.'));
    const page = isOpen ? (
      <ItemStage itemId={id} onClose={() => undefined} />
    ) : (
      <TutorChangeButton item={item} />
    );
    const t = await show([item], page, { [id]: '{"cards":["ser"]}' }, { setTutorChange });
    await t.press('Undo Fairuz’s change');
    expect(workbenchStore.getState().globalError).toBe('This version is no longer kept.');
  });

  it('keeps what was done since where the plugin can, and asks nothing', async () => {
    replacePlugins([keeping]);
    const t = await changedByBoth();
    await t.press('Undo Fairuz’s change');
    expect(t.cards()).toEqual(['ser', 'Card 3']);
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 3"]}');
    await t.press('Remove the last card');
    await t.press('Redo Fairuz’s change');
    expect(t.cards()).toEqual(['ser', 'ir']);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('asks as well when the plugin fails to keep it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = () => {
      throw new Error('broken');
    };
    const deck = { ...notable.items!.deck!, carryOver: broken };
    replacePlugins([{ ...notable, items: { deck } }]);
    const t = await changedByBoth();
    await t.press('Undo Fairuz’s change');
    expect(t.cards()).toEqual(['ser', 'ir', 'Card 3']);
    await t.press('Undo anyway');
    expect(t.cards()).toEqual(['ser']);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('shows what Undo made of it when it opened meanwhile, with what was done since', async () => {
    replacePlugins([keeping]);
    const t = await show([deckItem()], null, { [id]: '{"cards":["ser"]}' });
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    const open = t.holdAnswer('getPluginItem');
    await t.render(<ItemStage itemId={id} onClose={() => undefined} />);
    const undo = t.holdAnswer('setTutorChange');
    await t.press('Undo Fairuz’s change');
    await open();
    await t.press('Add a card');
    const cards = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
    expect(cards()).toEqual(['ser', 'ir', 'Card 3']);
    // The server took “ir” out already, so what is saved now would put it back.
    const saving = saveAllEditors();
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser"]}');
    await undo();
    await settle(() => void saving);
    expect(cards()).toEqual(['ser', 'Card 3']);
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 3"]}');
    expect(t.button('Redo Fairuz’s change')).toBeDefined();
  });

  it('has what could not be saved when it opens again, and saves it then', async () => {
    const tab = <ItemStage itemId={id} onClose={() => undefined} />;
    const t = await show([deckItem()], tab, { [id]: '{"cards":["ser"]}' });
    let isDown = true;
    t.makeTrouble(async (when, name) => {
      if (isDown && when === 'call' && name === 'updatePluginItem') throw new Error('Offline.');
    });
    await t.press('Add a card');
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser"]}');

    await t.render(tab);
    const cards = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
    await vi.waitFor(() => expect(cards()).toEqual(['ser', 'Card 2']));
    isDown = false;
    await t.press('Add a card');
    await settle(() => void saveAllEditors());
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2","Card 3"]}');
    // Nothing of the first time is left to go over it.
    await t.render(null);
    await settle(() => void saveAllEditors());
    expect(t.updates.at(-1)!.data).toBe('{"cards":["ser","Card 2","Card 3"]}');
  });

  it('has data of an older format brought up to date before the plugin sees it', async () => {
    // Version 1 had the cards as one text.
    const upgrade = vi.fn((data: ItemData, from: number) => ({
      cards: from === 1 ? String(data.text).split(',') : [],
    }));
    const deck = { ...notable.items!.deck!, version: 2, upgrade, carryOver: carryCards };
    replacePlugins([{ ...notable, items: { deck } }]);
    const tab = <ItemStage itemId="pi_deck00000001" onClose={() => undefined} />;
    const t = await show([deckItem()], tab, { pi_deck00000001: '{"text":"ser,ir"}' });
    const cards = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
    expect(cards()).toEqual(['ser', 'ir']);
    // Looking at it saves nothing.
    expect([t.updates, upgrade.mock.calls.length]).toEqual([[], 1]);

    // The tutor's change is saved in the new format, and what is kept from before is in the old one.
    await t.toolAnswer('flashcards_add', { cards: ['ver'], itemId: 'pi_deck00000001' });
    expect(cards()).toEqual(['ser', 'ir', 'ver']);
    await t.press('Add a card');
    await t.press('Undo Fairuz’s change');
    expect(cards()).toEqual(['ser', 'ir', 'Card 4']);
    expect(t.data.get('pi_deck00000001')).toBe('{"cards":["ser","ir","Card 4"]}');
  });

  it('does not open data of a newer version for editing', async () => {
    const t = await show(
      [deckItem({ dataVersion: 2 })],
      <ItemStage itemId={id} onClose={() => undefined} />,
      { [id]: '{"cards":{"grouped":true}}' },
    );
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.host.textContent).toContain('Update Fairuz to edit this.');
    await t.render(null);
    expect(t.updates).toEqual([]);
  });
});

function Mentions() {
  return useMentionOptions('p').map((option) => (
    <p key={option.id}>{`${option.label}, ${option.hint}, ${option.of?.key}`}</p>
  ));
}
const lists = (
  <WorkbenchDialogsProvider value={{ openAddFiles: () => undefined }}>
    <ProjectSidebar />
    <Mentions />
  </WorkbenchDialogsProvider>
);

/** Nothing else is in the project. */
const alone: Partial<FairuzRpcClient> = {
  listProjects: async () => [],
  listResources: async () => [],
  listThreads: async () => [],
  listNotePages: async () => [],
  listArtifacts: async () => [],
  listMistakes: async () => [],
  listCrops: async () => [],
  getProjectOverview: async () => ({ chats: [], quizzes: [], reading: [] }),
};
/** What can be started, in the menu at the top of the sidebar. */
const canStart = async (t: Awaited<ReturnType<typeof show>>) => {
  await t.press('New');
  const items = [...document.querySelectorAll('[role="menuitem"]')].map((one) => one.textContent);
  await t.press('New');
  return items;
};

describe('the lists that items are in', () => {
  it('is in the sidebar and on the page of its section, and it can be mentioned', async () => {
    const inNote = deckItem({ id: 'pi_deck00000002', title: 'In a note', inNote: true });
    const t = await show([deckItem(), inNote], lists, {}, alone);
    await settle();
    expect(t.button('Verbs')).toBeDefined();
    // They make decks by hand, like their notes.
    expect(t.button('Notes and boards1')).toBeDefined();
    expect(await canStart(t)).toContain('New deck');
    expect(t.host.textContent).toContain('Verbs, Deck, flashcards/deck');
    expect(t.host.textContent).not.toContain('In a note');
    expect(t.host.textContent).not.toMatch(/whiteboard/i);
  });

  it('has nothing of a plugin that is not there', async () => {
    replacePlugins([]);
    const t = await show([deckItem()], <Mentions />);
    expect(t.host.textContent).toBe('');
  });
});

describe('the block of an item in a note', () => {
  const inNote = deckItem({ title: 'Cards', inNote: true, notePageId: 'np_1' });
  const block = (attrs: object = {}) =>
    JSON.stringify({
      type: 'doc',
      content: [{ type: 'pluginItem', attrs: { ...DECK, itemId: inNote.id, ...attrs } }],
    });
  const saves: string[] = [];
  const byLearner: boolean[] = [];
  const editor = createRef<NoteEditorHandle>();
  const note = (content: string) => (
    <NoteEditor
      ref={editor}
      projectId="p"
      notePageId="np_1"
      noteTitle="Spanish"
      initialContent={content}
      initialMarkdown=""
      resources={[]}
      onSave={async (snapshot) => {
        saves.push(snapshot.markdown);
        byLearner.push(snapshot.byLearner);
        editor.current?.markCommitted(snapshot.content);
      }}
      onJumpToPage={() => undefined}
      onUploadImage={() => new Promise(() => {})}
      resolveDrawingUrl={(id) => `/drawings/${id}`}
      resolveCropUrl={() => null}
    />
  );
  beforeEach(() => {
    saves.length = 0;
    byLearner.length = 0;
    layNothingOut();
  });

  it('tells what the learner did in the note from what Fairuz did', async () => {
    const t = await show([inNote], note(block()));
    await t.changeElsewhere({ ...inNote, imageDrawingId: 'drw_new' });
    await settle(saveAllEditors);
    expect(byLearner).toEqual([false]);

    // The tutor added something, and the learner did not.
    const tutorAdds = (markdown: string) => {
      editor.current!.write([{ id: 'npa_1', turnId: null, markdown, place: null }]);
      return editor.current!.getSnapshot()!;
    };
    expect(tutorAdds('From the tutor')).toMatchObject({ byLearner: false });
    editor.current!.appendNodes([{ type: 'paragraph', content: [{ type: 'text', text: 'Mine' }] }]);
    const added = tutorAdds('Also from the tutor');
    expect(added).toMatchObject({ byLearner: true });
    editor.current!.markCommitted(added.content);
    expect(editor.current!.getSnapshot()).toMatchObject({ byLearner: false });

    await t.press('Remove');
    await settle(saveAllEditors);
    expect(byLearner).toEqual([false, true]);
  });

  it('edits it in place of its picture, and saves it', async () => {
    const t = await show([inNote], note(block()), { [inNote.id]: '{"cards":["ser"]}' });
    await t.press('Click to edit');
    expect(itemLeases.holderOf(inNote.id)?.label).toBe('Spanish');
    await t.press('Add a card');
    const deck = t.host.querySelector('[data-testid="deck"]')!;
    await settle(() =>
      deck.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    await settle();
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(itemLeases.holderOf(inNote.id)).toBeNull();
    expect(t.updates.at(-1)).toMatchObject({ data: '{"cards":["ser","Card 2"]}' });
  });

  it('stays open while the learner uses the chat, and closes with a click anywhere else', async () => {
    const page = (
      <>
        {note(block())}
        <section data-chat>
          <p>What is this?</p>
        </section>
        <p id="elsewhere">Elsewhere</p>
      </>
    );
    const t = await show([inNote], page, { [inNote.id]: '{"cards":["ser"]}' });
    // A menu of the chat's or of the view's, over the window.
    const menu = document.body.appendChild(document.createElement('div'));
    menu.append(document.createElement('button'));
    const isOpen = () => t.host.querySelector('[data-testid="deck"]') !== null;
    const pointAt = async (target: globalThis.Node) => {
      await settle(() => target.dispatchEvent(new Event('pointerdown', { bubbles: true })));
      await settle();
    };
    await t.press('Click to edit');
    await pointAt(t.host.querySelector('[data-testid="deck"]')!);
    await pointAt(t.host.querySelector('[data-chat] p')!.firstChild!);
    await pointAt(menu.firstChild!);
    expect(isOpen()).toBe(true);
    await pointAt(t.host.querySelector('#elsewhere')!);
    expect(isOpen()).toBe(false);

    await t.press('Click to edit');
    expect(isOpen()).toBe(true);
    await pointAt(t.host.querySelector('.ProseMirror')!);
    expect(isOpen()).toBe(false);
    menu.remove();
  });

  it('takes keys for itself: the note does not keep the block selected meanwhile', async () => {
    const t = await show([inNote], note(block()), { [inNote.id]: '{"cards":["ser"]}' });
    await t.press('Click to edit');
    const selection = window.getSelection()!;
    // Browsers type, cut and paste where the selection is, whatever has the focus.
    selection.selectAllChildren(t.host.querySelector('.ProseMirror')!);
    const deck = t.host.querySelector('[data-testid="deck"]')!;
    await settle(() =>
      deck.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })),
    );
    expect(selection.rangeCount).toBe(0);
    expect(t.host.querySelector('[data-testid="deck"]')).not.toBeNull();
  });

  it('has the keys as soon as it opens, also in a view that only listens on the window', async () => {
    const View = ({ onChange, controls }: ItemViewProps) => {
      useEffect(() => {
        const grade = ({ key }: KeyboardEvent) => onChange(() => ({ cards: [`graded ${key}`] }));
        window.addEventListener('keydown', grade);
        return () => window.removeEventListener('keydown', grade);
      }, [onChange]);
      return controls;
    };
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View } } }]);
    const t = await show([inNote], note(block()));
    // As after putting it in from the menu of the note.
    t.host.querySelector<HTMLElement>('.ProseMirror')!.focus();
    await t.press('Click to edit');
    const { activeElement } = document;
    expect(activeElement?.matches('figure *')).toBe(true);
    await settle(() =>
      activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })),
    );
    await t.press('Done');
    expect(t.host.querySelector('figure')).not.toBeNull();
    expect(t.data.get(inNote.id)).toBe('{"cards":["graded 1"]}');
  });

  it('is not replaced by the next one that is put in', () => {
    const inEditor = new Editor({
      extensions: NOTE_CONTENT_EXTENSIONS,
      content: '<p>Verbs</p><p></p><p>Nouns</p>',
    });
    inEditor.commands.setTextSelection(8);
    const [kind] = kindsOf([notable]);
    insertItem(inEditor, kind!);
    insertItem(inEditor, kind!);
    expect(inEditor.getJSON().content.map(({ type }) => type)).toEqual([
      'paragraph',
      'pluginItem',
      'pluginItem',
      'paragraph',
    ]);
    inEditor.destroy();
  });

  it('goes away when nothing was put in it', async () => {
    const t = await show([inNote], note(block()));
    await t.press('Click to edit');
    const deck = t.host.querySelector('[data-testid="deck"]')!;
    await settle(() =>
      deck.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    await settle();
    expect(t.host.querySelector('figure')).toBeNull();
    expect(t.updates).toEqual([]);
  });

  it('stays in the note, empty, when a tab has it', async () => {
    const tabs = () => useWorkbenchTabs.getState().byProject.p?.groups.flatMap((g) => g.tabs);
    const t = await show([inNote], note(block()));
    await t.press('Click to edit');
    await t.press('Open in a tab');
    expect(tabs()).toMatchObject([{ kind: 'plugin_item', id: inNote.id }]);
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.host.querySelector('figure')).not.toBeNull();

    // Also when it is opened here again, and the tab takes it back.
    await t.press('Click to edit');
    expect(itemLeases.holderOf(inNote.id)?.label).toBe('Spanish');
    let release = () => {};
    await settle(() => {
      release = itemLeases.acquire(inNote.id, { id: 'tab', label: '', release: () => {} });
    });
    await settle();
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.host.querySelector('figure')).not.toBeNull();
    release();
    useWorkbenchTabs.setState({ byProject: {} });
  });

  it('takes back what the tutor changed while it is closed', async () => {
    const t = await show([inNote], note(block()), { [inNote.id]: '{"cards":["ser"]}' });
    await t.toolAnswer('flashcards_add', { itemId: inNote.id, cards: ['ir'] });
    await t.press('Undo Fairuz’s change');
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser"]}');
    await t.press('Click to edit');
    expect(t.host.querySelectorAll('li')).toHaveLength(1);
  });

  it('shows no picture any more once nothing is in it', async () => {
    replacePlugins([drawn]);
    let pictures = 0;
    const saveDrawing = async () => ({ id: `drw_${++pictures}` }) as never;
    const t = await show([inNote], note(block()), {}, { saveDrawing });
    const picture = () => t.host.querySelector('figure img')?.getAttribute('src') ?? null;
    await t.toolAnswer('flashcards_add', { itemId: inNote.id, cards: ['ir'] });
    await settle();
    expect(picture()).toBe('/drawings/drw_1');
    await t.press('Undo Fairuz’s change');
    expect(picture()).toBeNull();
    expect(t.host.textContent).not.toContain('Preview may be out of date');
    // Nor in the note itself, which is not the learner's work for that.
    await settle(saveAllEditors);
    expect(editor.current!.getSnapshot()!.content).not.toContain('drw_');
    expect(byLearner).not.toContain(true);

    await t.press('Redo Fairuz’s change');
    expect(picture()).toBe('/drawings/drw_2');
    await t.press('Edit');
    await t.press('Undo Fairuz’s change');
    await t.press('Done');
    expect(picture()).toBeNull();
  });

  it('stays, empty, when the view’s own undo takes what the tutor put in a new one', async () => {
    const t = await show([inNote], note(block()));
    await t.press('Click to edit');
    await t.toolAnswer('flashcards_add', { itemId: inNote.id, cards: ['ir'] });
    await settle();
    await t.press('Remove the last card');
    // At once, before that is saved.
    await t.press('Done');
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    await t.press('Redo Fairuz’s change');
    expect(t.data.get(inNote.id)).toBe('{"cards":["ir"]}');
  });

  describe('Discard, while a change of the tutor’s is being saved', () => {
    const discard = async (saved: Record<string, string>) => {
      const t = await show([inNote], note(block()), saved);
      const { rpcClient } = workbenchStore.getState();
      const { promise: later, resolve } = Promise.withResolvers<void>();
      const slow = new Proxy(rpcClient!, {
        get: (own, name) =>
          name === 'savePluginTool'
            ? (input: never) => own.savePluginTool(input).finally(() => later)
            : (Reflect.get(own, name) as unknown),
      });
      workbenchStore.setState({ rpcClient: slow });
      await t.press('Click to edit');
      if (Object.keys(saved).length > 0) await t.press('Add a card');
      await settle(() => void t.useTool('flashcards_add', { itemId: inNote.id, cards: ['ir'] }));
      await t.press('Discard');
      expect(t.host.querySelector('[data-testid="deck"]')).not.toBeNull();
      await settle(resolve);
      await settle();
      expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
      return t;
    };

    it('can bring it back', async () => {
      const t = await discard({ [inNote.id]: '{"cards":["ser"]}' });
      expect(t.data.get(inNote.id)).toBe('{"cards":["ser"]}');
      await t.press('Redo Fairuz’s change');
      await t.press('Redo anyway');
      expect(t.data.get(inNote.id)).toBe('{"cards":["ser","Card 2","ir"]}');
    });

    it('can bring it back into one that was new', async () => {
      const t = await discard({});
      expect(t.data.get(inNote.id)).toBeUndefined();
      await t.press('Redo Fairuz’s change');
      expect(t.data.get(inNote.id)).toBe('{"cards":["ir"]}');
    });
  });

  it('goes back all the way with Discard, and what the tutor changed can be put back', async () => {
    const t = await show([inNote], note(block()), { [inNote.id]: '{"cards":["ser"]}' });
    await t.press('Click to edit');
    await t.press('Add a card');
    await t.toolAnswer('flashcards_add', { itemId: inNote.id, cards: ['ir'] });
    await settle();
    await t.press('Discard');
    await settle();
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser"]}');
    // It can't know that nothing of what Discard brought back is missing there.
    await t.press('Redo Fairuz’s change');
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser"]}');
    await t.press('Redo anyway');
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser","Card 2","ir"]}');

    // Without anything of the tutor's there is nothing to put back.
    await t.press('Click to edit');
    await t.press('Add a card');
    await t.press('Discard');
    await settle();
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser","Card 2","ir"]}');
  });

  it('stays, empty, when Discard takes what the tutor put in a new one', async () => {
    const t = await show([inNote], note(block()));
    await t.press('Click to edit');
    await t.toolAnswer('flashcards_add', { itemId: inNote.id, cards: ['ir'] });
    await settle();
    await t.press('Discard');
    await settle();
    expect(t.host.querySelector('figure')).not.toBeNull();
    expect(t.data.get(inNote.id)).toBeUndefined();
    // Also when it is opened and left again.
    await t.press('Click to edit');
    await t.press('Done');
    await settle();
    await t.press('Redo Fairuz’s change');
    expect(t.data.get(inNote.id)).toBe('{"cards":["ir"]}');
  });

  it('goes on with the copy it gets when it was pasted from another project', async () => {
    const copy = { ...inNote, id: 'pi_copy00000001' };
    const asked: string[] = [];
    const t = await show(
      [],
      note(block()),
      {},
      {
        createPluginItemInNote: async ({ id }) => {
          asked.push(id);
          return copy;
        },
        getPluginItem: async () => ({ item: copy, data: '{"cards":["ser"]}' }),
      },
    );
    await t.press('Click to edit');
    expect(itemLeases.holderOf(copy.id)?.label).toBe('Spanish');
    expect(t.host.textContent).toContain('ser');
    expect(asked).toEqual([inNote.id]);
  });

  it('keeps showing the picture when its plugin is not there, and stays in the note', async () => {
    replacePlugins([]);
    const item = { ...inNote, imageDrawingId: 'drw_1' };
    const t = await show([item], note(block({ drawingId: 'drw_1', caption: 'Verbs' })));
    expect(t.host.querySelector('figure img')?.getAttribute('src')).toBe('/drawings/drw_1');
    expect(t.button('Click to edit')).toBeUndefined();
    expect(t.button('Edit')).toBeUndefined();
    expect(t.button('Remove')).toBeDefined();
    expect(t.host.querySelector('[role="alert"]')).toBeNull();
    // Opening it changes nothing in the note.
    expect(saves).toEqual([]);
  });

  it('says that its plugin is off where there is no picture, and is edited once it is on', async () => {
    const page = (
      <>
        <PluginSwitches />
        {note(block())}
      </>
    );
    const t = await show([inNote], page, { [inNote.id]: '{"cards":["ser"]}' });
    const figure = () => t.host.querySelector('figure')!;
    await t.press('Decks');
    expect(figure().textContent).toContain('“Decks” is turned off in Settings.');
    expect(t.button('Click to edit')).toBeUndefined();
    await t.press('Decks');
    expect(figure().textContent).not.toContain('turned off');
    await t.press('Click to edit');
    expect(figure().textContent).toContain('ser');
  });

  it('saves what was changed when its plugin is turned off meanwhile', async () => {
    const page = (
      <>
        <PluginSwitches />
        {note(block())}
      </>
    );
    const t = await show([inNote], page, { [inNote.id]: '{"cards":["ser"]}' });
    await t.press('Click to edit');
    await t.press('Add a card');
    await t.press('Decks');
    expect(t.host.querySelector('[data-testid="deck"]')).toBeNull();
    expect(t.data.get(inNote.id)).toBe('{"cards":["ser","Card 2"]}');
    expect(itemLeases.holderOf(inNote.id)).toBeNull();
    expect(t.host.querySelector('figure')).not.toBeNull();
  });
});

describe('the switches in Settings', () => {
  const other: Plugin = { id: 'mind-maps', name: { id: 'Mind maps', message: 'Mind maps' } };

  it('take a plugin out of the lists and put it back, with everything it had', async () => {
    const page = (
      <>
        <PluginSwitches />
        {lists}
      </>
    );
    const t = await show([deckItem()], page, {}, alone);
    await settle();
    expect(t.button('Decks')!.getAttribute('aria-checked')).toBe('true');
    await t.press('Decks');
    expect(t.switches).toEqual({ flashcards: false });
    expect(t.button('Verbs')).toBeUndefined();
    expect(t.button('Notes and boards1')).toBeUndefined();
    expect(await canStart(t)).not.toContain('New deck');
    expect(t.host.textContent).not.toContain('Verbs');
    await t.press('Decks');
    expect(t.button('Verbs')).toBeDefined();
    expect(t.host.textContent).toContain('Verbs, Deck, flashcards/deck');
  });

  it('do not undo each other when two are pressed at once', async () => {
    replacePlugins([notable, other]);
    const t = await show([], <PluginSwitches />);
    const isOn = (name: string) => t.button(name)!.getAttribute('aria-checked');
    await settle(() => {
      t.button('Decks')!.click();
      t.button('Mind maps')!.click();
    });
    await settle();
    expect(t.switches).toEqual({ flashcards: false, 'mind-maps': false });
    expect([isOn('Decks'), isOn('Mind maps')]).toEqual(['false', 'false']);
  });
});
