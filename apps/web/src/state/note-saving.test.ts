// @vitest-environment jsdom
import { NOTE_PAGE_TITLE_MAX_CHARS } from '@fairuz/contracts';
import type { Editor } from '@tiptap/react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { layNothingOut } from '../plugins/testing/window.tsx';
import { type Kind, SlowServer } from '../testing/slow-server.ts';
import type { Place } from '../testing/typing-window.tsx';

/** What typing at random found (`typing-at-random.test.ts`), each on its own. */

const { search } = vi.hoisted(() => {
  // Before React is loaded, so that it draws by the same clock.
  vi.useFakeTimers();
  return { search: { projectId: '' } };
});

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ state: { location: { search } } }),
  useSearch: ({ select }: { select: (from: object) => unknown }) => select(search),
}));

layNothingOut();
vi.spyOn(console, 'warn').mockImplementation(() => undefined);
afterAll(() => void vi.useRealTimers());

/** What a refusal is called here. */
const NOT_SAVED = 'Something went wrong.';

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A window that stays open goes on by the same clock, and slows down all that come after it. */
let closeLast = async () => {};
afterEach(() => closeLast());

async function write(kind: Kind, places: readonly Place[]) {
  await closeLast();
  const server = new SlowServer();
  const written = server.makeNew(kind);
  search.projectId = written.projectId;
  vi.stubGlobal('WebSocket', server.openPage());
  vi.resetModules();
  const { openWindow } = await import('../testing/typing-window.tsx');
  const window = openWindow(written, {
    canShow: true,
    getBootstrap: () => server.bootstrap,
    reload: () => undefined,
  });
  closeLast = async () => {
    closeLast = async () => {};
    window.leave();
    server.leavePage();
    // It is kept by what it still has in mind to do later.
    await pass(10 * 60_000);
    server.db.close();
  };
  await pass(50);
  const show = async (next: readonly Place[], ms = 100) => {
    window.show(next);
    await pass(ms);
  };
  await show(places);
  const editor = () => {
    const found = window.host.querySelector('.fairuz-note-editor');
    return (found as { editor?: Editor } | null)?.editor ?? null;
  };
  const endOf = (words: string) => {
    let at = 0;
    editor()!.state.doc.descendants((node, pos) => {
      if (node.text?.includes(words)) at = pos + node.text.indexOf(words) + words.length;
    });
    return at;
  };
  const press = async (selector: string, name: string) => {
    const all = [...document.querySelectorAll<HTMLElement>(selector)];
    all.find(({ textContent }) => textContent === name)!.click();
    await pass(50);
  };
  return {
    server,
    window,
    show,
    note: () => server.noteIn(written.projectId)!,
    saved: () => server.textOf(written),
    text: () => editor()?.getText({ blockSeparator: ' ' }).trim(),
    clear: () => editor()!.commands.clearContent(true),
    toEnd: () => editor()!.commands.setTextSelection(editor()!.state.doc.content.size),
    type: (text: string) => {
      const { state, view } = editor()!;
      view.dispatch(state.tr.insertText(text));
    },
    /** At the end of the note that is open in a tab, beside the one next to the page. */
    typeInTab: (text: string) => {
      const tab = window.host.querySelector('main .fairuz-note-editor') as unknown as {
        editor: Editor;
      };
      const { state, view } = tab.editor;
      view.dispatch(state.tr.insertText(text, state.doc.content.size - 1));
    },
    undo: () => editor()!.commands.undo(),
    redo: () => editor()!.commands.redo(),
    split: () => editor()!.commands.splitBlock(),
    /** All of the note, as the learner could have written it. */
    put: async (...content: object[]) => {
      editor()!.commands.setContent({ type: 'doc', content }, { emitUpdate: true });
      await pass(2_000);
    },
    caretAfter: (words: string) => editor()!.commands.setTextSelection(endOf(words)),
    takeOut: (words: string) => {
      const { state, view } = editor()!;
      const end = endOf(words);
      view.dispatch(state.tr.delete(end - words.length, end));
    },
    status: () =>
      [...window.host.querySelectorAll('span')]
        .map(({ textContent }) => textContent)
        .find((said) => said === 'Saved' || said === 'Saving…'),
    name: () => window.host.querySelector<HTMLTextAreaElement>('.fairuz-note-title')?.value,
    rename: (name: string) => {
      const field = window.host.querySelector<HTMLTextAreaElement>('.fairuz-note-title')!;
      field.focus();
      const { prototype } = HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, name);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return field;
    },
    /** Each message takes longer than the one before, such as an answer after the news of it. */
    spreadOut: () => {
      let ms = 0;
      server.onTheWayMs = () => (ms += 10);
    },
    /** Something in the menu of the note beside the file, or in that of its tab (`Comment options`). */
    choose: async (name: string, menu = 'Comment actions') => {
      window.host.querySelector<HTMLElement>(`[aria-label="${menu}"]`)!.click();
      await pass(50);
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      items.find((item) => item.textContent === name)!.click();
      await pass(1_000);
    },
    /** In its tab, which stands beside the file. It takes as long as the server does. */
    deleteInTab: async (ms = 1_000) => {
      await show(['reader', 'tab']);
      window.host.querySelector<HTMLElement>('[aria-label="Comment options"]')!.click();
      await pass(50);
      await press('[role="menuitem"]', 'Delete…');
      await press('[role="dialog"] button', 'Delete comment');
      await pass(ms);
    },
    /** All that is saved of any note, by what it is on. */
    allSaved: () =>
      server.db.listNotePages(written.projectId).map(({ id, anchor }) => {
        const { markdown } = server.db.getNotePageDetail(id)!;
        return `${anchor ? 'on the highlight' : 'on its own'}: ${markdown}`;
      }),
    /** Whether the window could close without losing anything. */
    canClose: async () => {
      const { saveAllEditors } = await import('./autosave.ts');
      const isSaved = saveAllEditors();
      await pass(100);
      return isSaved;
    },
    /** To save anything. */
    refuse: (isRefused = true) => {
      server.refuses = (method) => isRefused && /update|apply|ensure/i.test(method);
    },
  };
}

describe('a note that opens', () => {
  it('starts with what was written last beside the file, when that closes', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    await t.show(['reader', 'tab']);
    t.type(' two');
    // Before it was saved.
    await t.show(['tab']);
    expect(t.text()).toBe('one two');
    expect(t.saved()).toBe('one two');
  });

  it('starts with what its last editor could not save, and saves that', async () => {
    const t = await write('note', ['tab']);
    t.type('one');
    t.refuse();
    await t.show([]);
    await t.show(['tab']);
    expect(t.text()).toBe('one');
    expect(t.saved()).toBe('');
    t.refuse(false);
    t.toEnd();
    t.type(' two');
    await pass(2_000);
    expect(t.saved()).toBe('one two');
  });

  it('starts with the newest of what could not be saved, when several saves fail at once', async () => {
    const t = await write('note', ['tab']);
    t.server.busyMs = () => 2_000;
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    t.type('one');
    await pass(1_500);
    t.type(' two');
    // The first save is under way. This is one with the addition in it.
    await pass(600);
    expect(t.text()).toBe('one two From the tutor');
    await t.show([], 20);
    await t.show(['tab'], 20);
    t.server.kill();
    await pass(200);
    expect(t.text()).toBe('one two From the tutor');
    t.server.startAgain();
    t.server.busyMs = () => 1;
    t.window.follow({ phase: 'ready', server: 2 });
    await pass(1_000);
    expect(t.saved()).toBe('one two From the tutor');
  });

  it('does not wait for an editor that closed before it was there', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    await t.show([]);
    t.server.busyMs = () => 100;
    await t.show(['reader', 'tab'], 50);
    await t.show(['tab'], 1_500);
    expect(t.text()).toBe('one');
  });

  it('starts with the name that could not be saved, and says so', async () => {
    const t = await write('note', ['tab']);
    t.refuse();
    t.rename('A name');
    await t.show([]);
    await t.show(['tab']);
    expect(t.name()).toBe('A name');
    expect(t.window.host.textContent).toContain(NOT_SAVED);
    expect(t.status()).toBeUndefined();
    t.refuse(false);
    void t.window.close();
    await pass(100);
    expect(t.note().title).toBe('A name');
  });

  it('says nothing more of a name that could not be saved, once that was taken back', async () => {
    const t = await write('note', ['tab']);
    const was = t.name();
    t.refuse();
    const field = t.rename('A name');
    await pass(1_000);
    expect(t.window.host.textContent).toContain(NOT_SAVED);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await pass(100);
    expect(t.name()).toBe(was);
    expect(t.window.host.textContent).not.toContain(NOT_SAVED);
    expect(t.status()).toBe('Saved');
  });

  it('does so also when it is the first of a passage and has no page yet', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    t.refuse();
    await t.show([]);
    t.refuse(false);
    await t.show(['reader']);
    expect(t.text()).toBe('one');
    expect(t.saved()).toBe('one');
  });

  it('stays empty when its first words were erased before the server had them', async () => {
    const t = await write('highlight', ['reader']);
    // Longer than a request waits for its answer.
    t.server.onTheWayMs = () => 20_000;
    t.type('one');
    await pass(2_000);
    t.clear();
    await pass(1_000);
    await t.show([]);
    t.server.onTheWayMs = () => 2;
    await t.show(['reader']);
    await pass(60_000);
    expect([t.text(), t.allSaved()]).toEqual(['', ['on the highlight: ']]);
  });

  it('is not taken for a new one while nobody knows which notes there are', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    const { db } = t.server;
    const list = vi.spyOn(db, 'listNotePages').mockImplementation(() => {
      throw new Error('Not now.');
    });
    // In another window.
    vi.resetModules();
    vi.stubGlobal('WebSocket', t.server.openPage());
    const { openWindow } = await import('../testing/typing-window.tsx');
    const { host, show, leave } = openWindow(
      { ...t.server.makeNew('highlight'), projectId: search.projectId },
      { canShow: true, getBootstrap: () => t.server.bootstrap, reload: () => undefined },
    );
    await pass(50);
    show(['reader']);
    await pass(100);
    list.mockRestore();
    expect(host.querySelector('.fairuz-note-editor')).toBeNull();
    leave();
  });

  it('has what was put in it from elsewhere just then', async () => {
    const t = await write('note', []);
    await t.show(['tab'], 1);
    void t.window.append('A passage');
    await pass(100);
    expect(t.text()).toBe('A passage');
    t.type('Mine. ');
    await pass(2_000);
    expect(t.saved()).toContain('A passage');
    expect(t.saved()).toContain('Mine.');
  });
});

describe('a note or a highlight that goes while words wait to be saved', () => {
  it('stays deleted', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    t.type(' two');
    t.spreadOut();
    await t.choose('Delete comment');
    expect(t.allSaved()).toEqual([]);
    expect(await t.canClose()).toBe(true);
    expect(t.allSaved()).toEqual([]);
  });

  it('is still saved when it could not be deleted', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    t.server.refuses = (method) => method === 'notePages.delete';
    t.server.busyMs = () => 1_500;
    t.type(' two');
    void t.choose('Delete comment');
    await pass(100);
    t.type(' three');
    await pass(10_000);
    expect(t.allSaved()).toEqual(['on the highlight: one two three']);
  });

  it('moves with those words, and leaves nothing on the highlight', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    t.type(' two');
    t.spreadOut();
    await t.choose('Turn into a note');
    expect(t.allSaved()).toEqual(['on its own: one two']);
  });

  it.each([false, true])(
    'takes what was never saved along (closed before: %s)',
    async (isClosed) => {
      const t = await write('highlight', ['reader']);
      t.refuse();
      t.type('one');
      if (isClosed) await t.show([]);
      void t.window.removeHighlight();
      await pass(1_000);
      expect(await t.canClose()).toBe(true);
      t.refuse(false);
      expect(await t.canClose()).toBe(true);
      expect(t.allSaved()).toEqual([]);
    },
  );

  // A chat about it keeps the passage, which is no highlight any more.
  it.each([false, true])(
    'goes with its highlight, whatever they type then (with a chat about it: %s)',
    async (hasChat) => {
      const t = await write('highlight', ['reader']);
      t.type('one');
      await pass(2_000);
      if (hasChat) {
        const { db } = t.server;
        const { projectId } = t.note();
        const about = { scope: 'project', resourceId: null, pageNum: null, pinned: false } as const;
        const chat = db.createThread({ projectId, title: 'Chat', ...about });
        db.attachCropToThread('crop_1', chat.id);
      }
      t.server.busyMs = () => 1_000;
      t.type(' two');
      void t.window.removeHighlight();
      await pass(100);
      t.type(' three');
      await pass(10_000);
      t.server.busyMs = () => 1;
      expect(t.allSaved()).toEqual([]);
      expect(await t.canClose()).toBe(true);
      expect(t.allSaved()).toEqual([]);
    },
  );

  it('leaves the note behind with those words, when it is to be kept', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    t.type(' two');
    t.spreadOut();
    void t.window.removeHighlight(true);
    await pass(1_000);
    expect(t.allSaved()).toEqual(['on its own: one two']);
    expect(await t.canClose()).toBe(true);
  });
});

describe('a note that is open beside the page and deleted in its tab', () => {
  /** With a note, and nobody asks for another one. */
  async function beside(text = 'one') {
    const t = await write('highlight', ['reader']);
    t.window.setNoteAsked(false);
    t.type(text);
    await pass(2_000);
    expect(t.allSaved()).toEqual([`on the highlight: ${text}`]);
    return t;
  }

  it('is gone there too, and the next key does not bring it back', async () => {
    const t = await beside();
    await t.deleteInTab();
    expect(t.allSaved()).toEqual([]);
    // As when it is deleted there.
    expect(t.text()).toBeUndefined();
    t.window.setNoteAsked(true);
    await pass(100);
    expect(t.text()).toBe('');
    t.type('two');
    await pass(2_000);
    expect(t.allSaved()).toEqual(['on the highlight: two']);
    // This one shows it as well.
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    await pass(100);
    expect(t.text()).toBe('two From the tutor');
  });

  it.each([false, true])(
    'makes way for one that the tutor wrote there since (at the same moment: %s)',
    async (isAtOnce) => {
      const t = await beside();
      const tellMade = () => t.server.tellTutorMade('crop_1', 'From the tutor');
      if (isAtOnce) t.server.onAnswer = ({ method }) => method === 'notePages.delete' && tellMade();
      await t.deleteInTab();
      if (!isAtOnce) tellMade();
      await t.show(['reader'], 1_000);
      expect(t.text()).toBe('From the tutor');
      t.toEnd();
      t.type('. Mine');
      await pass(2_000);
      expect(t.allSaved()).toEqual(['on the highlight: From the tutor. Mine']);
    },
  );

  it('leaves the words behind that could not be saved, in a new note', async () => {
    const t = await beside('one hal');
    t.refuse();
    t.type('ves');
    t.split();
    t.type('two');
    await pass(2_000);
    expect(t.window.host.textContent).toContain(NOT_SAVED);
    t.refuse(false);
    await t.deleteInTab();
    // Each word is whole.
    expect(t.text()).toBe('halves two');
    expect(t.allSaved()).toEqual(['on the highlight: halves\n\ntwo']);
    t.toEnd();
    t.type(' three');
    await pass(2_000);
    expect(t.allSaved()).toEqual(['on the highlight: halves\n\ntwo three']);
    expect(await t.canClose()).toBe(true);
  });

  it.each([false, true])(
    'shows those words, and that they are not saved, for as long as that is so (opened again: %s)',
    async (isOpenedAgain) => {
      const t = await beside();
      t.refuse();
      t.type(' two');
      await pass(2_000);
      if (isOpenedAgain) {
        await t.show([]);
        await t.show(['reader'], 1_000);
        expect(t.text()).toBe('one two');
      }
      await t.deleteInTab(2_000);
      expect([t.text(), t.allSaved()]).toEqual(['two', []]);
      expect(t.window.host.textContent).toContain(NOT_SAVED);
      expect(await t.canClose()).toBe(false);
      t.refuse(false);
      t.toEnd();
      t.type(' three');
      await pass(2_000);
      expect(t.allSaved()).toEqual(['on the highlight: two three']);
      expect(await t.canClose()).toBe(true);
    },
  );

  it.each([
    // The server is at the delete for so long. A save goes out 0.8 s after the last word.
    { what: 'wait', ms: 600, isMore: false },
    { what: 'are on their way', ms: 1_500, isMore: false },
    { what: 'do both', ms: 1_500, isMore: true },
  ])('leaves the words behind that $what when it goes', async ({ ms, isMore }) => {
    const t = await beside();
    await t.show(['reader', 'tab']);
    t.server.busyMs = () => ms;
    const sent: string[] = [];
    t.server.onAnswer = ({ method }) => sent.push(method);
    await t.deleteInTab(100);
    t.window.host.querySelector<HTMLElement>('.fairuz-note-editor')!.focus();
    t.type(' two');
    await pass(1_100);
    if (isMore) t.type(' three');
    await pass(ms * 8);
    const words = isMore ? 'two three' : 'two';
    expect([t.text(), t.allSaved()]).toEqual([words, [`on the highlight: ${words}`]]);
    expect(sent.includes('notePages.update')).toBe(ms > 1_000);
    // They were in the middle of it, and can go on.
    expect(document.activeElement).toBe(t.window.host.querySelector('.fairuz-note-editor'));
    t.type(' more');
    t.server.busyMs = () => 1;
    await pass(5_000);
    expect(await t.canClose()).toBe(true);
    expect(t.allSaved()).toEqual([`on the highlight: ${words} more`]);
  });

  it.each([
    // As when “Note” is pressed again in that moment.
    { what: 'at once', isClosed: false },
    { what: 'after the panel was closed', isClosed: true },
  ])('opens $what with the words that were on their way', async ({ isClosed }) => {
    const t = await beside();
    await t.show(['reader', 'tab']);
    t.server.busyMs = () => 1_500;
    if (!isClosed) t.window.setNoteAsked(true);
    await t.deleteInTab(100);
    t.type(' two');
    await pass(1_000);
    if (isClosed) await t.show([]);
    await pass(700);
    await t.show(['reader']);
    // Deleted, and the server has not got to anything else yet.
    expect([t.text(), t.allSaved()]).toEqual([undefined, []]);
    expect(t.window.host.textContent).toContain('Opening comment…');
    await pass(15_000);
    t.toEnd();
    t.type(' three');
    await pass(10_000);
    expect(t.allSaved()).toEqual(['on the highlight: two three']);
  });

  it.each([
    // As when the learner is quicker there.
    { what: 'before what the tutor has just written there', isWrittenIn: false },
    { what: 'below what somebody has written in since', isWrittenIn: true },
  ])('puts those words $what', async ({ isWrittenIn }) => {
    const t = await beside();
    t.refuse();
    t.type(' two');
    await pass(2_000);
    t.refuse(false);
    t.server.onAnswer = ({ method }) => {
      if (method !== 'notePages.delete') return;
      t.server.tellTutorMade('crop_1', 'From the tutor');
      if (!isWrittenIn) return;
      const words = [{ type: 'text', text: 'Written in' }];
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: words }] };
      const text = { content: JSON.stringify(doc), markdown: 'Written in' };
      t.server.db.updateNotePage(t.note().id, text);
    };
    await t.deleteInTab(3_000);
    const all = isWrittenIn ? ['Written in', 'two'] : ['two', 'From the tutor'];
    expect([t.text(), t.allSaved()]).toEqual([
      all.join(' '),
      [`on the highlight: ${all.join('\n\n')}`],
    ]);
    expect(await t.canClose()).toBe(true);
  });

  it('leaves their first words behind, when it was the tutor who made it', async () => {
    const t = await write('highlight', ['reader']);
    t.window.setNoteAsked(false);
    t.refuse();
    t.type('one');
    t.server.tellTutorMade('crop_1', 'From the tutor');
    await pass(1_000);
    expect([t.text(), t.allSaved()]).toEqual(['one', ['on the highlight: From the tutor']]);
    t.refuse(false);
    await t.deleteInTab();
    expect([t.text(), t.allSaved()]).toEqual(['one', ['on the highlight: one']]);
    expect(await t.canClose()).toBe(true);
  });

  it('leaves those words once, also when the answer to that got lost', async () => {
    const t = await beside();
    await t.show(['reader', 'tab']);
    t.server.busyMs = () => 600;
    await t.deleteInTab(100);
    t.type(' two');
    await pass(700);
    // Longer than a request waits for its answer. The server does what it is asked all the same.
    t.server.onTheWayMs = () => 20_000;
    await t.show([], 40_000);
    t.server.onTheWayMs = () => 2;
    t.server.busyMs = () => 1;
    expect(t.allSaved()).toEqual(['on the highlight: two']);
    await pass(60_000);
    await t.show(['reader'], 5_000);
    expect(await t.canClose()).toBe(true);
    expect(t.allSaved()).toEqual(['on the highlight: two']);
    expect(t.text()).toBe('two');
  });

  it('leaves nothing behind of what the tutor was putting in it', async () => {
    const t = await beside();
    t.server.refuses = (method) => method === 'notePages.applyAdditions';
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    await pass(1_000);
    expect(t.text()).toBe('one From the tutor');
    await t.deleteInTab();
    expect([t.text(), t.allSaved()]).toEqual([undefined, []]);
    expect(await t.canClose()).toBe(true);
  });

  it('takes their first words along once they are saved, when it was the tutor who made it', async () => {
    const t = await write('highlight', ['reader', 'tab']);
    t.window.setNoteAsked(false);
    t.server.busyMs = () => 1_500;
    t.type('one');
    t.server.tellTutorMade('crop_1', 'From the tutor');
    // They are on their way there, and get there before the note is deleted.
    await pass(850);
    let saved = '';
    t.server.onAnswer = ({ method }) => {
      if (method === 'notePages.ensureForCrop') saved ||= t.saved();
    };
    await t.deleteInTab(20_000);
    expect(saved).toBe('one');
    expect([t.text(), t.allSaved()]).toEqual([undefined, []]);
  });

  it.each([false, true])(
    'leaves nothing behind when it is deleted beside the page, whatever they type then (only just begun: %s)',
    async (isBegun) => {
      const t = await write('highlight', ['reader']);
      t.window.setNoteAsked(false);
      t.refuse(isBegun);
      t.type('one');
      if (isBegun) t.server.tellTutorMade('crop_1', 'From the tutor');
      await pass(1_000);
      expect(t.allSaved()).toEqual([`on the highlight: ${isBegun ? 'From the tutor' : 'one'}`]);
      t.refuse(false);
      t.server.busyMs = () => 1_500;
      t.spreadOut();
      t.type(' two');
      void t.choose('Delete comment');
      await pass(100);
      t.type(' three');
      await pass(20_000);
      expect([t.text(), t.allSaved()]).toEqual([undefined, []]);
      t.server.busyMs = () => 1;
      expect(await t.canClose()).toBe(true);
      expect(t.allSaved()).toEqual([]);
    },
  );

  it('leaves the next one alone while they write in the one that was moved', async () => {
    const t = await beside();
    await t.show(['reader', 'tab']);
    await t.choose('Turn into a note', 'Comment options');
    await t.show(['reader', 'moved']);
    t.window.setNoteAsked(true);
    await pass(100);
    t.type('two');
    await pass(2_000);
    t.typeInTab(' more');
    await pass(2_000);
    const notes = t.server.db.listNotePages(t.note().projectId);
    t.server.tellTutorAdded(notes.find(({ anchor }) => anchor)!.id, 'From the tutor');
    await pass(2_000);
    expect(t.text()).toBe('two From the tutor');
    expect(t.allSaved().toSorted()).toEqual([
      'on its own: one more',
      'on the highlight: two\n\nFrom the tutor',
    ]);
  });

  it('is not copied when it is moved there instead', async () => {
    const t = await beside();
    t.type(' two');
    await t.show(['reader', 'tab'], 10);
    await t.choose('Turn into a note', 'Comment options');
    expect(t.allSaved()).toEqual(['on its own: one two']);
    await t.show(['reader']);
    expect(t.text()).toBeUndefined();
    t.window.setNoteAsked(true);
    await pass(100);
    t.type('three');
    await pass(2_000);
    expect(t.allSaved().toSorted()).toEqual(['on its own: one two', 'on the highlight: three']);
  });
});

describe('what the learner saves on a highlight from its chat', () => {
  it('is there with the first word of a note that they have just begun', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await Promise.all([t.window.saveReply('A reply'), pass(1_000)]);
    expect(t.text()).toBe('one A reply');
    t.type(' two');
    await pass(2_000);
    expect(t.allSaved()).toEqual(['on the highlight: one two\n\nA reply']);
  });

  it('is not saved over a word that could not be saved, and says so', async () => {
    const t = await write('highlight', ['reader']);
    t.refuse();
    t.type('one');
    const saving = expect(t.window.saveReply('A reply')).rejects.toThrow();
    await pass(1_000);
    await saving;
    t.refuse(false);
    await Promise.all([t.window.saveReply('A reply'), pass(1_000)]);
    expect(t.allSaved()).toEqual(['on the highlight: one\n\nA reply']);
  });
});

describe('what the tutor adds', () => {
  it('is there when it makes the note of a highlight that is open and still empty', async () => {
    const t = await write('highlight', ['reader']);
    t.server.tellTutorMade('crop_1', 'From the tutor');
    await pass(100);
    expect(t.text()).toBe('From the tutor');
    t.toEnd();
    t.type('. Mine');
    await pass(2_000);
    expect(t.saved()).toBe('From the tutor. Mine');
  });

  it('leaves the keyboard where it is when it makes such a note', async () => {
    for (const isInNote of [false, true]) {
      const t = await write('highlight', ['reader']);
      const chat = document.body.appendChild(document.createElement('textarea'));
      if (!isInNote) chat.focus();
      t.server.tellTutorMade('crop_1', 'From the tutor');
      await pass(100);
      const note = t.window.host.querySelector('.fairuz-note-editor');
      expect([t.text(), document.activeElement === (isInNote ? note : chat)]).toEqual([
        'From the tutor',
        true,
      ]);
      chat.remove();
    }
  });

  it('is there when it comes right after such a note, and so is a passage', async () => {
    let taken = 0;
    for (const ms of [0, 10, 20, 30, 40, 50, 60, 80, 100]) {
      const t = await write('highlight', ['reader']);
      t.spreadOut();
      t.server.tellTutorMade('crop_1', '');
      await pass(10);
      t.server.tellTutorAdded(t.note().id, 'From the tutor');
      await pass(ms);
      // Refused while the window has not heard of the note.
      const passage = t.window.append('A passage').then(
        () => ['A passage'],
        () => [],
      );
      await pass(3_000);
      const put = await passage;
      taken += put.length;
      t.toEnd();
      t.type(' Mine');
      await pass(3_000);
      const saved = t.saved();
      for (const words of ['From the tutor', ...put, 'Mine']) {
        expect(saved, `after ${ms} ms`).toContain(words);
      }
    }
    expect(taken).toBeGreaterThan(4);
  });

  it('is not what the first words of the learner are taken for', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    const editor = t.window.host.querySelector('.fairuz-note-editor');
    // Until the server has it, and has not said so yet.
    for (let ms = 0; ms < 3_000 && !t.saved(); ms += 5) await pass(5);
    t.clear();
    await pass(100);
    t.type('two');
    await pass(3_000);
    expect(t.window.host.querySelector('.fairuz-note-editor')).toBe(editor);
    expect([t.text(), t.saved()]).toEqual(['two', 'two']);
  });

  it('is there also where the learner had a note before', async () => {
    for (const goodbye of ['Delete comment', 'Turn into a note']) {
      const t = await write('highlight', ['reader']);
      t.type('Mine');
      await pass(2_000);
      await t.choose(goodbye);
      t.window.setNoteAsked(false);
      await pass(50);
      t.window.setNoteAsked(true);
      await pass(100);
      expect(t.text()).toBe('');
      t.server.tellTutorMade('crop_1', 'From the tutor');
      await pass(100);
      expect(t.text(), goodbye).toBe('From the tutor');
    }
  });

  it('leaves the caret in the word that is being written', async () => {
    const t = await write('note', ['tab']);
    t.type('hal');
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    await pass(100);
    t.type('ve');
    // So does what goes in from elsewhere, such as a note that they asked for.
    void t.window.append('A note');
    await pass(100);
    t.type('s');
    expect(t.text()).toBe('halves From the tutor A note');
  });

  it('comes to the note beside a file as well', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    await pass(100);
    expect(t.text()).toBe('one From the tutor');
    void t.window.append('A passage');
    await pass(100);
    t.type(' two');
    await pass(2_000);
    expect(t.saved()).toContain('A passage');
  });

  it('is there once, also when the note closed before that could be saved', async () => {
    const t = await write('note', ['tab']);
    t.refuse();
    t.server.tellTutorAdded(t.note().id, 'From the tutor');
    await pass(100);
    expect(t.text()).toBe('From the tutor');
    await t.show([]);
    t.refuse(false);
    await t.show(['tab']);
    expect(t.text()).toBe('From the tutor');
    expect(t.server.db.listNoteAdditions(t.note().id, { status: 'pending' })).toEqual([]);
    expect(t.saved()).toBe('From the tutor');
  });
});

describe('what the tutor writes on a highlight whose note the learner has just begun', () => {
  const FROM_TUTOR = 'From the tutor';
  const waiting = (t: Awaited<ReturnType<typeof write>>) =>
    t.server.db.listNoteAdditions(t.note().id, { status: 'pending' }).map((one) => one.markdown);
  /** They wrote a word, and the tutor made the note in the same moment. */
  async function begun(places: readonly Place[] = ['reader']) {
    const t = await write('highlight', places);
    t.type('one');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    return t;
  }

  it('is there after their words, which go on where the caret is', async () => {
    const t = await write('highlight', ['reader']);
    t.type('hal');
    const editor = t.window.host.querySelector('.fairuz-note-editor');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(100);
    t.type('ves');
    await pass(2_000);
    expect([t.text(), t.saved()]).toEqual(['halves From the tutor', 'halves From the tutor']);
    expect(t.window.host.querySelector('.fairuz-note-editor')).toBe(editor);
    expect(waiting(t)).toEqual([]);
  });

  it('is there too when the window only hears of it as it saves their words', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    await pass(790);
    // The news of it and the first save pass each other.
    t.server.onTheWayMs = () => 20;
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(2_000);
    expect([t.text(), t.saved()]).toEqual(['one From the tutor', 'one From the tutor']);
  });

  it('is there too when their note was only just opening', async () => {
    for (const ms of [0, 1, 2, 3, 5, 10]) {
      const t = await write('highlight', []);
      await t.show(['reader'], ms);
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await pass(200);
      t.toEnd();
      t.type('. Mine');
      await pass(2_000);
      expect(t.saved(), `after ${ms} ms`).toBe('From the tutor. Mine');
    }
  });

  it('is an addition like any other: it says so, and Ctrl+Z takes out nothing else', async () => {
    const t = await begun();
    await pass(2_000);
    expect(t.window.host.textContent).toContain('Added.');
    t.undo();
    await pass(2_000);
    expect([t.text(), t.saved()]).toEqual(['one', 'one']);
    await t.show([]);
    await t.show(['reader'], 2_000);
    expect(t.text()).toBe('one');
  });

  it.each([
    ['reader', ['reader']],
    ['reader, and in a tab as well', ['reader', 'tab']],
  ] as const)('comes in the order it was written (%s)', async (_, places) => {
    for (const ms of [0, 5, 10, 20, 40, 80]) {
      const t = await write('highlight', places);
      t.spreadOut();
      t.type('one');
      t.server.tellTutorMade('crop_1', 'The first thing.');
      // In what it has just written there, and after it.
      const place = { replaces: 'first', orAtEnd: false };
      t.server.tellTutorAdded(t.note().id, 'best', place, 'turn_1');
      await pass(ms);
      t.server.tellTutorAdded(t.note().id, 'The second.');
      await pass(3_000);
      const all = 'one The best thing. The second.';
      expect([t.text(), t.saved()], `after ${ms} ms`).toEqual([all, all]);
      expect(t.server.db.listNoteAdditions(t.note().id).map(({ status }) => status)).toEqual([
        'applied',
        'applied',
        'applied',
      ]);
    }
  });

  it('is all there is when they take their word out again', async () => {
    // Before it is sent, while it is on its way, and once it is there.
    for (const ms of [0, 5, 10, 20, 30, 50, 100, 1_000]) {
      const t = await write('highlight', ['reader']);
      t.spreadOut();
      t.type('one');
      t.server.tellTutorMade('crop_1', 'The first thing.');
      const place = { replaces: 'first', orAtEnd: false };
      t.server.tellTutorAdded(t.note().id, 'best', place, 'turn_1');
      await pass(ms);
      t.takeOut('one');
      await pass(3_000);
      const all = 'The best thing.';
      expect([t.text(), t.saved()], `after ${ms} ms`).toEqual([all, all]);
    }
  });

  it('is there when they take out a word that the server ended without having saved', async () => {
    const t = await write('highlight', ['reader']);
    t.server.busyMs = () => 2_000;
    t.type('one');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(500);
    t.takeOut('one');
    t.server.kill();
    await pass(200);
    expect(t.saved()).toBe(FROM_TUTOR);
    t.server.startAgain();
    t.server.busyMs = () => 1;
    t.window.follow({ phase: 'ready', server: 2 });
    await pass(60_000);
    expect([t.text(), t.saved()]).toEqual([FROM_TUTOR, FROM_TUTOR]);
  });

  it('is there when they take out a word that could not be saved', async () => {
    const t = await write('highlight', ['reader']);
    t.refuse();
    t.type('one');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(1_000);
    expect([t.text(), t.saved()]).toEqual(['one', FROM_TUTOR]);
    t.clear();
    await pass(1_000);
    expect(t.text()).toBe(FROM_TUTOR);
    t.refuse(false);
    t.toEnd();
    t.type('. Mine');
    await pass(2_000);
    expect(t.saved()).toBe('From the tutor. Mine');
  });

  it('waits for the note to open again when they closed it after the first key', async () => {
    for (const ms of [0, 5, 10, 50]) {
      const t = await write('highlight', ['reader']);
      t.spreadOut();
      t.type('o');
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await t.show([], ms);
      await pass(2_000);
      expect([t.saved(), waiting(t)], `after ${ms} ms`).toEqual(['o', [FROM_TUTOR]]);
      await t.show(['tab'], 2_000);
      expect([t.text(), t.saved()]).toEqual(['o From the tutor', 'o From the tutor']);
      expect(waiting(t)).toEqual([]);
    }
  });

  it('is there once their words can be saved, without another key', async () => {
    const t = await write('highlight', ['reader']);
    t.refuse();
    t.type('one');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(3_000);
    expect([t.text(), t.saved()]).toEqual(['one', FROM_TUTOR]);
    expect(t.window.host.textContent).toContain(NOT_SAVED);
    t.refuse(false);
    await pass(30_000);
    expect([t.text(), t.saved()]).toEqual(['one From the tutor', 'one From the tutor']);
    expect(t.window.host.textContent).not.toContain(NOT_SAVED);
  });

  it('is there once when nobody heard that their words were saved', async () => {
    const t = await write('highlight', ['reader']);
    t.type('one');
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    // Longer than a request waits for its answer.
    t.server.onTheWayMs = () => 20_000;
    await pass(5);
    t.type(' two');
    await pass(50_000);
    t.server.onTheWayMs = () => 2;
    await pass(90_000);
    expect([t.text(), t.saved()]).toEqual(['one two From the tutor', 'one two From the tutor']);
  });

  it.each(['reader', 'tab'] as const)(
    'is not written over by what could not be saved before the note closed (%s)',
    async (place) => {
      const t = await write('highlight', ['reader']);
      t.refuse();
      t.type('one');
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await pass(100);
      await t.show([]);
      await t.show([place], 1_000);
      expect(t.saved()).toBe(FROM_TUTOR);
      await t.show([]);
      t.refuse(false);
      await t.show([place], 2_000);
      expect([t.text(), t.saved()]).toEqual(['one From the tutor', 'one From the tutor']);
    },
  );

  it('is there when a tab takes over the note', async () => {
    const t = await begun(['reader', 'tab']);
    await pass(20);
    t.type(' two');
    await t.show(['tab'], 2_000);
    expect([t.text(), t.saved()]).toEqual(['one two From the tutor', 'one two From the tutor']);
    expect(t.allSaved()).toHaveLength(1);
  });

  it('is there, and so is a passage that they put in just then', async () => {
    for (const isRefused of [false, true]) {
      const t = await write('highlight', ['reader']);
      t.refuse(isRefused);
      t.type('one');
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await pass(50);
      const put = t.window.append('A passage');
      await pass(100);
      t.refuse(false);
      await pass(10_000);
      await put;
      expect(t.saved()).toBe(t.text());
      for (const words of ['one', FROM_TUTOR, 'A passage']) expect(t.saved()).toContain(words);
    }
  });

  it('is not written over by a passage, nor by words of a note that closed', async () => {
    const t = await write('highlight', ['reader']);
    t.refuse();
    t.type('one');
    await t.show([]);
    t.server.tellTutorMade('crop_1', FROM_TUTOR);
    await pass(100);
    t.refuse(false);
    await Promise.all([t.window.append('A passage'), pass(1_000)]);
    await t.show(['reader'], 2_000);
    expect([t.text(), t.saved()]).toEqual([
      'one A passage From the tutor',
      'one A passage From the tutor',
    ]);
  });

  it('goes with the note when that is deleted, and their word does not bring it back', async () => {
    for (const place of ['tab', 'reader'] as const) {
      const t = await write('highlight', ['reader']);
      t.refuse();
      t.type('one');
      if (place === 'tab') await t.show([]);
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await pass(1_000);
      if (place === 'tab') {
        await t.show(['tab']);
        await t.choose('Delete…', 'Comment options');
        const dialog = document.querySelector('[role="dialog"]')!;
        const buttons = [...dialog.querySelectorAll('button')];
        buttons.find(({ textContent }) => textContent === 'Delete comment')!.click();
        await pass(1_000);
      } else await t.choose('Delete comment');
      t.refuse(false);
      expect(await t.canClose()).toBe(true);
      expect(t.allSaved(), place).toEqual([]);
    }
  });

  it.each(['moves', 'is kept without its highlight'])(
    'stays with their words when the note %s',
    async (what) => {
      const t = await write('highlight', ['reader']);
      t.refuse();
      t.type('one');
      t.server.tellTutorMade('crop_1', FROM_TUTOR);
      await pass(1_000);
      t.refuse(false);
      if (what === 'moves') await t.choose('Turn into a note');
      else await Promise.all([t.window.removeHighlight(true), pass(1_000)]);
      expect(await t.canClose()).toBe(true);
      await pass(5_000);
      const [note, ...others] = t.allSaved();
      expect(others).toEqual([]);
      expect(note).toMatch(/^on its own: one/);
      expect([note, ...waiting(t)].join(' ')).toContain(FROM_TUTOR);
    },
  );
});

describe('what the tutor changes in a note', () => {
  const at = (replaces: string) => ({ replaces, orAtEnd: false });
  const line = (t: Awaited<ReturnType<typeof write>>) =>
    [...t.window.host.querySelectorAll<HTMLElement>('[role="status"]')].find((one) =>
      one.textContent!.includes('Changed by Fairuz'),
    );
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const listItem = (...content: object[]) => ({ type: 'listItem', content });
  const marked = (t: Awaited<ReturnType<typeof write>>) =>
    [...t.window.host.querySelectorAll('.tutor-changed')].map(({ textContent }) => textContent);
  const press = async (t: Awaited<ReturnType<typeof write>>, name: string) => {
    const buttons = [...line(t)!.querySelectorAll('button')];
    buttons.find((one) => (one.ariaLabel ?? one.textContent) === name)!.click();
    await pass(2_000);
  };

  it.each([
    ['note', 'tab'],
    ['highlight', 'reader'],
  ] as const)('is there at once, says so, and can be undone (%s)', async (kind, place) => {
    const t = await write(kind, [place]);
    t.type('one two three');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(100);
    expect(t.text()).toBe('one 2 three');
    expect(line(t)).toBeDefined();
    expect(t.window.host.querySelector('.tutor-changed')?.textContent).toBe('one 2 three');
    await pass(2_000);
    expect(t.saved()).toBe('one 2 three');
    await press(t, 'Undo');
    expect(t.text()).toBe('one two three');
    expect(t.saved()).toBe('one two three');
    expect(line(t)).toBeUndefined();
    expect(t.window.host.querySelector('.tutor-changed')).toBeNull();
    expect(t.server.db.listNoteAdditions(t.note().id)).toMatchObject([{ status: 'undone' }]);
  });

  it('waits for the note to open, and can still be undone when that was long ago', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await t.show([]);
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(100);
    expect(t.saved()).toBe('one two three');
    await t.show(['tab']);
    expect(t.text()).toBe('one 2 three');
    await t.show([], 2_000);
    await t.show(['tab']);
    expect(line(t)).toBeDefined();
    // What they write elsewhere since stays.
    void t.window.append('Mine');
    await pass(100);
    await press(t, 'Undo');
    expect(t.saved()).toBe('one two three Mine');
  });

  it('keeps what it can be undone with until the note is saved without it', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(2_000);
    t.refuse();
    await press(t, 'Undo');
    expect(t.text()).toBe('one two three');
    expect(t.saved()).toBe('one 2 three');
    const { swap } = t.server.db.listNoteAdditions(t.note().id)[0]!;
    expect(swap).not.toBeNull();
    t.refuse(false);
  });

  it('is kept with a click, and says no more of it', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(2_000);
    await press(t, 'Keep the change');
    expect(line(t)).toBeUndefined();
    await t.show([]);
    await t.show(['tab']);
    expect(t.text()).toBe('one 2 three');
    expect(line(t)).toBeUndefined();
  });

  it('goes with Ctrl+Z as well, as one step that has nothing of theirs in it', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await pass(2_000);
    t.type(' four');
    t.server.tellTutorAdded(t.note().id, '1', at('one'), 'turn_1');
    t.server.tellTutorAdded(t.note().id, '3', at('three'), 'turn_1');
    await pass(100);
    expect(t.text()).toBe('1 two 3 four');
    t.undo();
    await pass(100);
    expect(t.text()).toBe('one two three four');
    expect(line(t)).toBeUndefined();
  });

  it('leaves the caret in the word that is being written', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three hal');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, 'someone', at('one'));
    await pass(100);
    t.type('ves');
    expect(t.text()).toBe('someone two three halves');
  });

  it('is not made where the note says something else by now, and says that', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await pass(2_000);
    t.clear();
    t.type('all anew');
    t.server.tellTutorAdded(t.note().id, '2', at('two'));
    await pass(2_000);
    expect(t.saved()).toBe('all anew');
    expect(t.window.host.textContent).toContain('One change could not be made');
    expect(t.server.db.listNoteAdditions(t.note().id)).toMatchObject([{ status: 'failed' }]);
  });

  it('of several replies is undone one after the other, also when the note was closed', async () => {
    const t = await write('note', ['tab']);
    await t.put(paragraph('My first own words.'), paragraph('Between.'), paragraph('My second.'));
    await t.show([]);
    t.server.tellTutorAdded(t.note().id, 'Shortened.', at('My first own words.'), 'turn_1');
    t.server.tellTutorAdded(t.note().id, 'Also.', at('My second.'), 'turn_2');
    t.server.tellTutorAdded(t.note().id, 'Shorter.', at('Shortened.'), 'turn_3');
    await t.show(['tab'], 2_000);
    expect(t.text()).toBe('Shorter. Between. Also.');
    expect(marked(t)).toEqual(['Shorter.', 'Also.']);
    await press(t, 'Undo');
    expect(t.text()).toBe('Shortened. Between. Also.');
    await press(t, 'Undo');
    expect(t.text()).toBe('Shortened. Between. My second.');
    await press(t, 'Undo');
    expect(t.saved()).toBe('My first own words. Between. My second.');
    expect(line(t)).toBeUndefined();
  });

  it('stays to undo when they write beside it, and gives back what they wrote over', async () => {
    const t = await write('note', ['tab']);
    await t.put(paragraph('Above.'), paragraph('My own words.'), paragraph('Below.'));
    t.server.tellTutorAdded(t.note().id, '', at('My own words.'), 'turn_1');
    await pass(2_000);
    expect(t.window.host.querySelector('.tutor-cut-before')?.textContent).toBe('Below.');
    t.caretAfter('Above');
    t.type(' it all');
    await pass(2_000);
    await t.show([]);
    await t.show(['tab'], 2_000);
    await press(t, 'Undo');
    expect(t.saved()).toBe('Above it all. My own words. Below.');

    t.server.tellTutorAdded(t.note().id, 'Under.', at('Below.'), 'turn_2');
    await pass(2_000);
    t.caretAfter('Under');
    t.type(' this');
    await pass(2_000);
    await press(t, 'Undo');
    expect(t.saved()).toBe('Above it all. My own words. Under this. Below.');
    expect(t.window.host.textContent).toContain('what stood there before is at the end');
    expect(line(t)).toBeUndefined();
  });

  it('is not undone twice, with Ctrl+Z and then with the button', async () => {
    const t = await write('note', ['tab']);
    await t.put(paragraph('Above.'), paragraph('My own words.'));
    t.server.tellTutorAdded(t.note().id, '', at('My own words.'), 'turn_1');
    await pass(2_000);
    t.undo();
    await pass(2_000);
    expect(t.saved()).toBe('Above. My own words.');
    expect(line(t)).toBeUndefined();
  });

  it('of paragraphs into bullets is made whole or not at all', async () => {
    const t = await write('note', ['tab']);
    await t.put(...['First.', 'Second.', 'Third.'].map(paragraph));
    const { markdown } = t.server.db.getNotePageDetail(t.note().id)!;
    t.server.tellTutorAdded(t.note().id, '- First.\n- Second.\n- Third.', at(markdown), 'turn_1');
    await pass(2_000);
    expect(t.server.db.getNotePageDetail(t.note().id)!.markdown).toBe(
      '- First.\n- Second.\n- Third.',
    );
    await press(t, 'Undo');
    expect(t.server.db.getNotePageDetail(t.note().id)!.markdown).toBe(markdown);
  });

  it('stays to undo when another editor takes over the note', async () => {
    const t = await write('highlight', ['reader']);
    await t.put(paragraph('one two three'), paragraph('four'));
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(2_000);
    expect(marked(t)).toEqual(['one 2 three']);
    // Open as page.
    await t.show(['tab'], 2_000);
    expect(marked(t)).toEqual(['one 2 three']);
    t.caretAfter('four');
    t.type(' five');
    await pass(2_000);
    await press(t, 'Undo');
    expect(t.saved()).toBe('one two three four five');
    expect(t.allSaved()).toHaveLength(1);
  });

  describe('and that they took back with Ctrl+Z', () => {
    const texts = ['My first.', 'My second.', 'My third.', 'My fourth.'];
    const status = (t: Awaited<ReturnType<typeof write>>) =>
      t.server.db.listNoteAdditions(t.note().id).map((one) => one.status);
    async function takenBack(short = 'All of it in short.') {
      const t = await write('note', ['tab']);
      await t.put(...texts.map(paragraph));
      const { markdown } = t.server.db.getNotePageDetail(t.note().id)!;
      t.server.tellTutorAdded(t.note().id, short, at(markdown), 'turn_1');
      await pass(2_000);
      expect(t.text()).toBe(short);
      t.undo();
      await pass(2_000);
      expect(t.text()).toBe(texts.join(' '));
      return t;
    }

    it('is taken back for good: what they write then is theirs, also when it opens again', async () => {
      const t = await takenBack();
      expect(line(t)).toBeUndefined();
      expect(status(t)).toEqual(['undone']);
      t.caretAfter('My third');
      t.type(' one');
      await pass(2_000);
      expect(line(t)).toBeUndefined();
      expect(marked(t)).toEqual([]);
      await t.show([], 2_000);
      await t.show(['tab'], 2_000);
      expect(line(t)).toBeUndefined();
      expect(t.saved()).toBe(texts.join(' ').replace('third', 'third one'));
    });

    it('is so as well for a line that was only taken out', async () => {
      const t = await write('note', ['tab']);
      await t.put(...texts.map(paragraph));
      t.server.tellTutorAdded(t.note().id, '', at('My second.'), 'turn_1');
      await pass(2_000);
      t.undo();
      await pass(2_000);
      t.caretAfter('My second');
      t.type(' one');
      await pass(2_000);
      expect(line(t)).toBeUndefined();
      expect(t.text()).toBe(texts.join(' ').replace('second', 'second one'));
    });

    it('is not by what they write, though it says for a moment what the old line did', async () => {
      const t = await write('note', ['tab']);
      await t.put(paragraph('Milk'), paragraph('End.'));
      t.server.tellTutorAdded(t.note().id, 'Oat', at('Milk'), 'turn_1');
      await pass(2_000);
      t.caretAfter('Oat');
      t.type(' drink');
      t.toEnd();
      for (const letter of ' Milk') t.type(letter);
      t.split();
      for (const letter of 'Milk') t.type(letter);
      await pass(2_000);
      t.type('shake');
      await pass(2_000);
      expect(status(t)).toEqual(['applied']);
      await press(t, 'Undo');
      expect(t.saved()).toBe('Oat drink End. Milk Milkshake Milk');
    });

    it('can be undone again once redo has brought it back', async () => {
      const t = await takenBack();
      t.redo();
      await pass(2_000);
      expect(line(t)).toBeDefined();
      expect(status(t)).toEqual(['applied']);
      await press(t, 'Undo');
      expect(t.saved()).toBe(texts.join(' '));
      expect(status(t)).toEqual(['undone']);
      // Undo itself goes with Ctrl+Z too.
      t.undo();
      await pass(2_000);
      expect(line(t)).toBeDefined();
      expect(t.saved()).toBe('All of it in short.');
    });

    it('is so for a line that was taken out, whatever they take back of their own', async () => {
      const t = await write('note', ['tab']);
      await t.put(...texts.map(paragraph));
      t.server.tellTutorAdded(t.note().id, '', at('My second.'), 'turn_1');
      await pass(2_000);
      t.undo();
      await pass(2_000);
      t.caretAfter('My second');
      t.type(' good');
      await pass(2_000);
      t.type(' one');
      await pass(2_000);
      t.undo();
      await pass(2_000);
      expect(line(t)).toBeUndefined();
      expect(status(t)).toEqual(['undone']);
      expect(t.text()).toBe(texts.join(' ').replace('second', 'second good'));
    });

    it('is there again with Ctrl+Z after Undo, and so are the old words to reach', async () => {
      const t = await write('note', ['tab']);
      const cells = (type: string, ...all: string[]) => ({
        type: 'tableRow',
        content: all.map((words) => ({ type, content: [paragraph(words)] })),
      });
      const rows = [cells('tableHeader', 'word', 'means'), cells('tableCell', 'chat', 'a cat')];
      await t.put(paragraph('Above.'), { type: 'table', content: rows }, paragraph('Below.'));
      t.server.tellTutorAdded(t.note().id, 'cat', at('a cat'), 'turn_1');
      await pass(2_000);
      t.caretAfter('word');
      t.type(' (fr)');
      await pass(2_000);
      await press(t, 'Undo');
      expect(t.text()).toContain('a cat');
      expect(t.window.host.textContent).toContain('is at the end now');
      t.undo();
      await pass(2_000);
      expect(t.text()).not.toContain('a cat');
      expect(t.window.host.textContent).not.toContain('is at the end now');
      await t.show([], 2_000);
      await t.show(['tab'], 2_000);
      await press(t, 'Undo');
      expect(t.text()).toContain('a cat');
      expect(line(t)).toBeUndefined();
    });

    it('is there when it opens, though the server refused to hear that it came back', async () => {
      const t = await takenBack();
      t.server.refuses = (method) => /settle/i.test(method);
      t.redo();
      await pass(2_000);
      expect(status(t)).toEqual(['undone']);
      await t.show([], 2_000);
      t.server.refuses = () => false;
      await t.show(['tab'], 2_000);
      expect(line(t)).toBeDefined();
      expect(status(t)).toEqual(['applied']);
      await press(t, 'Undo');
      expect(t.saved()).toBe(texts.join(' '));
    });

    it('is seen as that when the app closed before the server heard of it', async () => {
      const t = await write('note', ['tab']);
      await t.put(...texts.map(paragraph));
      t.server.tellTutorAdded(t.note().id, '2.', at('My second.'), 'turn_1');
      await pass(2_000);
      t.server.refuses = (method) => /settle/i.test(method);
      t.undo();
      await pass(2_000);
      expect(status(t)).toEqual(['applied']);
      t.server.refuses = () => false;
      await t.show([], 40_000);
      await t.show(['tab'], 2_000);
      expect(line(t)).toBeUndefined();
      expect(status(t)).toEqual(['undone']);
    });

    it('does not take along what they wrote right after it', async () => {
      const t = await write('note', ['tab']);
      await t.put(paragraph('one two three'));
      t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
      await pass(20);
      t.caretAfter('2');
      t.type(' and a half');
      t.undo();
      expect(t.text()).toBe('one 2 three');
      t.undo();
      expect(t.text()).toBe('one two three');
    });
  });

  describe('and put back when they asked for that', () => {
    async function putBack() {
      const t = await write('note', ['tab']);
      await t.put(paragraph('Above.'), paragraph('My own words.'), paragraph('Below.'));
      t.server.tellTutorAdded(t.note().id, 'Other.', at('My own words.'), 'turn_1');
      await pass(2_000);
      t.server.tellTutorAdded(t.note().id, 'My own words.', at('Other.'), 'turn_2');
      await pass(2_000);
      expect(t.saved()).toBe('Above. My own words. Below.');
      return t;
    }
    /** What Undo gives, for as long as there is one. */
    async function eachUndo(t: Awaited<ReturnType<typeof write>>) {
      const said: (string | undefined)[] = [];
      while (line(t) && said.length < 9) {
        await press(t, 'Undo');
        said.push(t.saved());
      }
      return said;
    }

    it('has an Undo for each of the two, and no more', async () => {
      const t = await putBack();
      expect(await eachUndo(t)).toEqual(['Above. Other. Below.', 'Above. My own words. Below.']);
    });

    it('has them when it opens again as well, though they wrote around it', async () => {
      const t = await putBack();
      await t.show([], 2_000);
      await t.show(['tab'], 2_000);
      t.caretAfter('Above');
      t.type(' it');
      t.caretAfter('Below');
      t.type(' it');
      await pass(2_000);
      expect(await eachUndo(t)).toEqual([
        'Above it. Other. Below it.',
        'Above it. My own words. Below it.',
      ]);
    });

    it('says nothing more of it once they keep that', async () => {
      const t = await putBack();
      await press(t, 'Keep the change');
      t.caretAfter('My own');
      t.type(' good');
      await pass(2_000);
      expect(line(t)).toBeUndefined();
      expect(t.saved()).toBe('Above. My own good words. Below.');
    });

    it('has the old words to undo to, when each reply only put back what another took', async () => {
      const t = await write('note', ['tab']);
      await t.put(...['Above.', 'First of my own.', 'Second of my own.', 'Below.'].map(paragraph));
      const both = 'First of my own.\n\nSecond of my own.';
      const all = `Above.\n\n${both}\n\nBelow.`;
      t.server.tellTutorAdded(t.note().id, 'Above.\n\nBelow.', at(all), 'turn_1');
      await pass(2_000);
      t.server.tellTutorAdded(t.note().id, all, at('Above.\n\nBelow.'), 'turn_2');
      await pass(2_000);
      t.caretAfter('Second');
      t.type(' and last');
      await pass(2_000);
      t.server.tellTutorAdded(t.note().id, 'Short.', at('First of my own.'), 'turn_3');
      await pass(2_000);
      t.caretAfter('Short');
      t.type(' and mine');
      await pass(2_000);
      expect(line(t)).toBeDefined();
      await press(t, 'Undo');
      expect(t.saved()).toContain('First of my own.');
      expect(t.saved()).toContain('Short and mine.');
    });

    it('is so too when both waited for the note to open', async () => {
      const t = await write('note', ['tab']);
      await t.put(paragraph('Above.'), paragraph('My own words.'));
      await t.show([], 2_000);
      t.server.tellTutorAdded(t.note().id, 'Other.', at('My own words.'), 'turn_1');
      t.server.tellTutorAdded(t.note().id, 'My own words.', at('Other.'), 'turn_2');
      await t.show(['tab'], 2_000);
      await press(t, 'Keep the change');
      t.caretAfter('My own');
      t.type(' good');
      await pass(2_000);
      expect(line(t)).toBeUndefined();
    });
  });

  it('of a second try says so when it goes to the end, as the first is not there any more', async () => {
    const t = await write('note', ['tab']);
    await t.put(paragraph('Mine.'));
    const place = { replaces: 'The first try.', orAtEnd: true };
    t.server.tellTutorAdded(t.note().id, 'The second try.', place, 'turn_2');
    await pass(2_000);
    expect(t.text()).toBe('Mine. The second try.');
    expect(t.window.host.textContent).toContain('Added.');
  });

  it('is kept for one reply at a time', async () => {
    const t = await write('note', ['tab']);
    await t.put(paragraph('one two three'));
    t.server.tellTutorAdded(t.note().id, '1', at('one'), 'turn_1');
    await pass(2_000);
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_2');
    await pass(2_000);
    await press(t, 'Keep the change');
    expect(line(t)).toBeDefined();
    await press(t, 'Undo');
    // The word of the second stays, and what the first took out is there again.
    expect(t.text()).toContain('one two three');
    expect(line(t)).toBeUndefined();
  });

  describe('and how the note was before', () => {
    /** The menu of the note in its tab, or beside its file. */
    const menu = async (t: Awaited<ReturnType<typeof write>>) => {
      const button = ['Note options', 'Comment options', 'Comment actions']
        .map((name) => `[aria-label="${name}"]`)
        .join();
      t.window.host.querySelector<HTMLElement>(button)!.click();
      await pass(50);
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };
    const look = async (t: Awaited<ReturnType<typeof write>>) => {
      const items = await menu(t);
      items.find((one) => one.textContent === 'Before Fairuz changed it…')!.click();
      await pass(500);
      return document.querySelector<HTMLElement>('[role="dialog"]')!;
    };
    const pressIn = async (dialog: HTMLElement, name: string) => {
      const buttons = [...dialog.querySelectorAll('button')];
      buttons.find(({ textContent }) => textContent === name)!.click();
      await pass(1_000);
    };

    it.each([
      ['note', 'tab'],
      ['highlight', 'reader'],
    ] as const)('is there whatever was undone or kept since (%s)', async (kind, place) => {
      const t = await write(kind, [place]);
      t.type('one two three');
      await pass(2_000);
      expect((await menu(t)).map(({ textContent }) => textContent)).not.toContain(
        'Before Fairuz changed it…',
      );
      // Closed again.
      await menu(t);
      t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
      await pass(2_000);
      await press(t, 'Keep the change');
      t.toEnd();
      t.type(' four');
      await pass(2_000);
      expect(line(t)).toBeUndefined();
      const dialog = await look(t);
      expect(dialog.textContent).toContain('one two three');
      // Looking changes nothing, and it is no other note until they say so.
      await pressIn(dialog, 'Close');
      expect(t.saved()).toBe('one 2 three four');
      expect(t.allSaved()).toHaveLength(1);
    });

    it('is there once for each time it was changed, with what they wrote in between', async () => {
      const t = await write('note', ['tab']);
      await t.put(paragraph('one two three'));
      t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
      await pass(2_000);
      t.toEnd();
      t.type(' and the exam is on the 14th');
      await pass(2_000);
      // The same reply once more.
      t.server.tellTutorAdded(
        t.note().id,
        'Short.',
        at('one 2 three and the exam is on the 14th'),
        'turn_1',
      );
      await pass(2_000);
      const { db } = t.server;
      const { id } = t.note();
      const texts = db.listNotesBefore(id).map((one) => db.getNoteBefore(id, one.id)!.markdown);
      expect(texts).toEqual(['one 2 three and the exam is on the 14th', 'one two three']);
      const dialog = await look(t);
      expect(dialog.textContent).toContain('the exam is on the 14th');
      expect(dialog.querySelector('[aria-label="Which version"]')).not.toBeNull();
    });

    it('names a picture, and says where it is whole', async () => {
      const t = await write('note', ['tab']);
      const picture = { type: 'noteImage', attrs: { drawingId: 'drw_1', alt: 'My cell' } };
      await t.put(paragraph('one two three'), picture);
      t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
      await pass(2_000);
      const dialog = await look(t);
      expect(dialog.textContent).toContain('My cell');
      expect(dialog.textContent).toContain('They are there again when you save this');
    });

    it('can be a note of its own, whose name says that also when it is long', async () => {
      const t = await write('note', ['tab']);
      await t.put(paragraph('one two three'));
      t.rename('a'.repeat(NOTE_PAGE_TITLE_MAX_CHARS)).blur();
      await pass(2_000);
      t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
      await pass(2_000);
      const { id, projectId } = t.note();
      await pressIn(await look(t), 'Save as a note of its own');
      const { db } = t.server;
      const [copy, ...others] = db.listNotePages(projectId).filter((note) => note.id !== id);
      expect(others).toEqual([]);
      expect(copy!.title).toMatch(/^a+… \(as it was\)$/);
      expect(db.getNotePageDetail(copy!.id)!.markdown).toBe('one two three');
      expect(db.getNotePageDetail(id)!.markdown).toBe('one 2 three');
    });

    it('is shown when Undo could lose something, and the note is left alone', async () => {
      const keeps = '../components/notes/note-keeps.ts';
      vi.doMock(keeps, async (original) => ({
        ...(await original<object>()),
        isTakenBack: () => false,
      }));
      try {
        const t = await write('note', ['tab']);
        await t.put(paragraph('one two three'));
        t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
        await pass(2_000);
        void t.window.append('Mine');
        await pass(2_000);
        await press(t, 'Undo');
        expect(document.querySelector('[role="dialog"]')!.textContent).toContain('one two three');
        expect(t.window.host.textContent).toContain('can’t be undone here');
        expect(t.saved()).toBe('one 2 three Mine');
        expect(t.allSaved()).toHaveLength(1);
        expect(line(t)).toBeUndefined();
      } finally {
        vi.doUnmock(keeps);
      }
    });
  });

  it('leaves what they are typing in the same block where it is', async () => {
    const t = await write('note', ['tab']);
    const items = [listItem(paragraph('teh first')), listItem(paragraph('I am wri'))];
    await t.put({ type: 'bulletList', content: items }, paragraph('Next'));
    t.caretAfter('I am wri');
    t.server.tellTutorAdded(t.note().id, 'the', at('teh'), 'turn_1');
    await pass(100);
    t.type('ting');
    await pass(2_000);
    expect(t.saved()).toBe('the first I am writing Next');
  });

  it('keeps a sketch that stands in the same list', async () => {
    const t = await write('note', ['tab']);
    const { projectId, id } = t.note();
    const { items } = t.server.db;
    const itemId = 'pi_aaaaaaaaaaaaaaaa';
    const type = { pluginId: 'flashcards', kind: 'deck' };
    items.createInNote({ id: itemId, ...type, projectId, notePageId: id, title: 'Verbs' });
    const deck = { type: 'pluginItem', attrs: { ...type, itemId, caption: '', height: 700 } };
    await t.put({
      type: 'bulletList',
      content: [listItem(paragraph('teh first')), listItem(paragraph('See'), deck)],
    });
    t.server.tellTutorAdded(id, 'the', at('teh'), 'turn_1');
    await pass(3_000);
    items.sweepOrphans({ now: new Date(Date.now() + 8 * 24 * 60 * 60 * 1000) });
    expect(items.get(itemId)?.notePageId).toBe(id);
    expect(t.server.db.getNotePageDetail(id)!.content).toContain('"height":700');
  });

  it('opens a note with bold code in it, and one in which that was changed', async () => {
    const t = await write('note', []);
    const { id } = t.note();
    const code = { type: 'text', text: 'map', marks: [{ type: 'bold' }, { type: 'code' }] };
    const content = [{ type: 'text', text: 'Call ' }, code, { type: 'text', text: ' here.' }];
    // As an older version saved it.
    const doc = { type: 'doc', content: [{ type: 'paragraph', content }, paragraph('More.')] };
    t.server.db.updateNotePage(id, { content: JSON.stringify(doc) });
    t.server.tellTutorAdded(id, 'Call it.', at('Call **`map`** here.'), 'turn_1');
    await t.show(['tab'], 2_000);
    expect(t.text()).toBe('Call it. More.');
    await t.show([]);
    await t.show(['tab'], 2_000);
    expect(t.text()).toBe('Call it. More.');
    await press(t, 'Undo');
    expect(t.text()).toBe('Call map here. More.');
    // What the tutor writes like that is code, and nothing else.
    t.server.tellTutorAdded(id, 'Or **`filter`**.\n\n1. $$x^2$$');
    await pass(2_000);
    expect(t.server.db.listNoteAdditions(id).map(({ status }) => status)).toEqual([
      'undone',
      'applied',
    ]);
  });

  it('is not lost when it could not be saved before the note closed', async () => {
    const t = await write('note', ['tab']);
    t.type('one two three');
    await pass(2_000);
    t.refuse();
    t.server.tellTutorAdded(t.note().id, '2', at('two'), 'turn_1');
    await pass(100);
    await t.show([]);
    t.refuse(false);
    await t.show(['tab'], 2_000);
    expect(t.text()).toBe('one 2 three');
    expect(t.saved()).toBe('one 2 three');
    expect(line(t)).toBeDefined();
  });
});

it('a note says “Saved” only once it is, its name included', async () => {
  const t = await write('note', ['tab']);
  expect(t.status()).toBe('Saved');
  t.type('one');
  await pass(100);
  expect(t.status()).toBe('Saving…');
  await pass(2_000);
  expect(t.status()).toBe('Saved');
  t.rename('A name');
  await pass(100);
  expect(t.status()).toBe('Saving…');
  await pass(2_000);
  expect(t.status()).toBe('Saved');
  expect(t.note().title).toBe('A name');
});

it('beside a file, it says that it could not be saved, and not that it is trying', async () => {
  const t = await write('highlight', ['reader']);
  t.type('one');
  await pass(2_000);
  await t.show(['reader', 'tab']);
  expect(t.status()).toBe('Saved');
  t.refuse();
  t.type(' two');
  await pass(2_000);
  expect(t.window.host.textContent).toContain(NOT_SAVED);
  // Nor does the tab, which waits for the reader.
  expect(t.status()).toBeUndefined();
});

it('an earlier name that arrives late does not undo a newer one', async () => {
  const t = await write('note', ['tab']);
  t.server.busyMs = () => 1_000;
  t.rename('A');
  await pass(700);
  const field = t.rename('A name');
  await pass(50);
  // The first one is taken, and what comes after it is not.
  setTimeout(() => t.refuse(), 960);
  field.blur();
  await pass(1_500);
  expect(field.value).toBe('A name');
  await pass(2_000);
  t.refuse(false);
  t.server.busyMs = () => 1;
  void t.window.close();
  await pass(100);
  expect(t.note().title).toBe('A name');
});
