import type { PluginItem } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ItemData, ItemKind } from '../plugin.ts';
import { carryCards, flashcards } from '../testing/deck.tsx';
import {
  ItemSaver,
  type ItemScreen,
  type ItemServer,
  openItem,
  type SaveMade,
  unsavedOf,
} from './item-saver.ts';

const deck = flashcards.items!.deck!;
/** Like a whiteboard: read from its picture as well. */
const drawing: ItemKind = {
  ...deck,
  version: 3,
  toMarkdown: ({ lines }) => `${(lines as string[]).length} lines`,
  toImage: async ({ lines }) => new Blob([(lines as string[]).join()], { type: 'image/png' }),
  isEmpty: ({ lines }) => (lines as string[]).length === 0,
};

const ITEM: PluginItem = {
  id: 'pi_1',
  pluginId: 'flashcards',
  kind: 'deck',
  projectId: 'p1',
  title: 'Deck',
  inNote: false,
  notePageId: null,
  signs: [],
  imageDrawingId: null,
  imageStale: false,
  dataVersion: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  learnerUpdatedAt: null,
  tutorChange: null,
  madeInThreadId: null,
};

function fakeServer() {
  let version = 0;
  const saved = () => ({ ...ITEM, updatedAt: `2026-12-21T00:00:0${++version}.000Z` });
  return {
    update: vi.fn<ItemServer['update']>(async () => saved()),
    savePicture: vi.fn<NonNullable<ItemServer['savePicture']>>(async () => 'drw_1'),
  } satisfies ItemServer;
}

/** Like a view that starts again for every change of the tutor's. */
const SIMPLE: ItemScreen = { show: () => null, restart: () => undefined };

function open(
  options: {
    kind?: ItemKind;
    data?: ItemData | null;
    server?: ItemServer;
    screen?: ItemScreen;
  } = {},
): {
  saver: ItemSaver;
  close: () => void;
} {
  const { kind = deck, data = null, server = fakeServer(), screen = SIMPLE } = options;
  const saver = new ItemSaver({ itemId: ITEM.id, kind, data, server });
  return { saver, close: saver.open(screen) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saving an item', () => {
  it('saves text without a picture a moment after the last change', async () => {
    const server = fakeServer();
    const { saver } = open({ server });
    saver.changed(() => ({ cards: ['a'] }));
    await vi.advanceTimersByTimeAsync(400);
    saver.changed(() => ({ cards: ['a', 'b'] }));
    await vi.advanceTimersByTimeAsync(400);
    expect(server.update).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update.mock.calls).toEqual([
      [
        {
          itemId: ITEM.id,
          data: '{"cards":["a","b"]}',
          dataVersion: 1,
          markdown: 'a\nb',
          // It never has one, so that nobody waits for it.
          imageDrawingId: null,
        },
      ],
    ]);
    expect(server.savePicture).not.toHaveBeenCalled();
  });

  it('makes the picture in a pause, from what was saved', async () => {
    const server = fakeServer();
    const { saver } = open({ kind: drawing, server });
    saver.changed(() => ({ lines: ['one'] }));
    await vi.advanceTimersByTimeAsync(800);
    expect(server.update.mock.calls).toEqual([
      [{ itemId: ITEM.id, data: '{"lines":["one"]}', dataVersion: 3, markdown: '1 lines' }],
    ]);
    expect(server.savePicture).not.toHaveBeenCalled();

    // Changed again before the pause was over: one picture, of the last one.
    await vi.advanceTimersByTimeAsync(1_000);
    saver.changed(() => ({ lines: ['one', 'two'] }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.savePicture).toHaveBeenCalledTimes(1);
    expect(await server.savePicture.mock.calls[0]![0].text()).toBe('one,two');
    expect(server.update.mock.lastCall).toEqual([
      { itemId: ITEM.id, imageDrawingId: 'drw_1', basedOnUpdatedAt: '2026-12-21T00:00:02.000Z' },
    ]);
  });

  it('keeps no picture where there is no project to keep it in', async () => {
    const server = { ...fakeServer(), savePicture: null };
    const { saver } = open({ kind: drawing, server });
    saver.changed(() => ({ lines: ['one'] }));
    await saver.saveAll();
    expect(server.update).toHaveBeenCalledTimes(1);
    expect(server.update.mock.calls[0]![0]).toMatchObject({ imageDrawingId: null });
  });

  it('saves what is left when it closes, with its picture', async () => {
    const server = fakeServer();
    const { saver, close } = open({ kind: drawing, server });
    saver.changed(() => ({ lines: ['last'] }));
    close();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.update.mock.calls[0]![0]).toMatchObject({ data: '{"lines":["last"]}' });
    expect(server.savePicture).toHaveBeenCalledTimes(1);
  });

  it('keeps a change that could not be saved, and says so', async () => {
    const server = fakeServer();
    server.update.mockRejectedValueOnce(new Error('No connection.'));
    const onStatus = vi.fn();
    const saver = new ItemSaver({ itemId: ITEM.id, kind: deck, data: null, server, onStatus });
    saver.open(SIMPLE);
    saver.changed(() => ({ cards: ['a'] }));
    await expect(saver.save()).rejects.toThrow('No connection.');
    expect(onStatus).toHaveBeenLastCalledWith({ isSaving: false, error: 'No connection.' });

    await saver.save();
    expect(server.update.mock.lastCall![0]).toMatchObject({ data: '{"cards":["a"]}' });
    expect(onStatus).toHaveBeenLastCalledWith({ isSaving: false, error: null });
  });

  it('sends it again when the same content was on its way, and that fails', async () => {
    const server = fakeServer();
    const { promise, reject } = Promise.withResolvers<PluginItem>();
    server.update.mockReturnValueOnce(promise);
    const { saver } = open({ server });
    saver.changed(() => ({ cards: ['a'] }));
    const first = saver.save();
    await vi.advanceTimersByTimeAsync(0);
    saver.changed(() => ({ cards: ['a'] }));
    const second = saver.save();
    reject(new Error('No connection.'));
    await expect(first).rejects.toThrow('No connection.');
    await expect(second).rejects.toThrow('No connection.');
    await saver.save();
    expect(server.update).toHaveBeenCalledTimes(2);
  });

  it('saves what was done during a save, also of a view that always says it with one function', async () => {
    const server = fakeServer();
    const { promise, resolve } = Promise.withResolvers<PluginItem>();
    server.update.mockReturnValueOnce(promise);
    const { saver } = open({ server });
    let cards = ['a'];
    const read = () => ({ cards });
    saver.changed(read);
    await vi.advanceTimersByTimeAsync(800);
    expect(server.update).toHaveBeenCalledOnce();
    cards = ['a', 'b'];
    saver.changed(read);
    resolve(ITEM);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update.mock.lastCall![0].data).toBe('{"cards":["a","b"]}');
  });

  it('keeps nothing of an item once that is saved, though its view started again meanwhile', async () => {
    const server = fakeServer();
    const { promise, resolve } = Promise.withResolvers<PluginItem>();
    server.update.mockReturnValueOnce(promise);
    const { saver, close } = open({ server });
    saver.changed(() => ({ cards: ['a'] }));
    const saving = saver.save();
    await vi.advanceTimersByTimeAsync(0);
    saver.restarted();
    close();
    expect(unsavedOf(ITEM.id)).toEqual({ cards: ['a'] });
    resolve(ITEM);
    await saving;
    await vi.advanceTimersByTimeAsync(0);
    // Opened again, it would start with that, and save it over what is newer.
    expect(unsavedOf(ITEM.id)).toBeNull();
  });

  describe('while something is written, changed and changed back', () => {
    /** All three are under way at once, and the last has the same in it as the first. */
    async function thereAndBack() {
      const server = fakeServer();
      const answers = ['a', 'a b', 'a'].map((words) => {
        const answer = Promise.withResolvers<PluginItem>();
        server.update.mockReturnValueOnce(answer.promise);
        return { ...answer, words };
      });
      const { saver } = open({ server });
      for (const { words } of answers) {
        saver.changed(() => ({ cards: words.split(' ') }));
        saver.save().catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(server.update).toHaveBeenCalledTimes(3);
      return { server, saver, answers };
    }

    it('keeps what was written last when only that could not be saved', async () => {
      const { server, saver, answers } = await thereAndBack();
      answers[0]!.resolve(ITEM);
      answers[1]!.resolve(ITEM);
      await vi.advanceTimersByTimeAsync(0);
      answers[2]!.reject(new Error('offline'));
      await vi.advanceTimersByTimeAsync(0);
      expect(saver.unsaved).toEqual({ cards: ['a'] });

      // The tutor's change is made of that, so it goes along: undone, it leaves no “b”.
      const save = vi.fn<SaveMade>(async () => ITEM);
      await saver.changeFromOutside('tutor', () => ({ cards: ['a', 'tutor'] }), save);
      expect(save.mock.calls[0]![1]).toMatchObject({ data: '{"cards":["a"]}' });
      expect(server.update).toHaveBeenCalledTimes(3);
    });

    it('does not send again what is saved, though the same failed before', async () => {
      const { server, saver, answers } = await thereAndBack();
      answers[0]!.reject(new Error('offline'));
      answers[1]!.resolve(ITEM);
      answers[2]!.resolve(ITEM);
      await vi.advanceTimersByTimeAsync(0);
      expect(saver.unsaved).toBeNull();
      saver.changed(() => ({ cards: ['a'] }));
      await saver.save();
      expect(server.update).toHaveBeenCalledTimes(3);
      saver.changed(() => ({ cards: ['a'] }));
      const save = vi.fn<SaveMade>(async () => ITEM);
      await saver.changeFromOutside('tutor', () => ({ cards: ['a', 'tutor'] }), save);
      expect(save.mock.calls[0]![1]).toBeUndefined();
    });
  });

  it('forgets what is not saved of an item that is deleted', async () => {
    const server = fakeServer();
    const { saver, close } = open({ server });
    saver.changed(() => ({ cards: ['a'] }));
    saver.abandon();
    close();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update).not.toHaveBeenCalled();
  });

  it('still saves the work when no text can be made of it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const server = fakeServer();
    const kind: ItemKind = {
      ...deck,
      toMarkdown: () => {
        throw new Error('A bug in the plugin');
      },
    };
    const { saver } = open({ kind, server });
    saver.changed(() => ({ cards: ['a'] }));
    await saver.save();
    expect(server.update.mock.calls[0]![0]).toMatchObject({
      data: '{"cards":["a"]}',
      markdown: null,
    });
    error.mockRestore();
  });

  it('adds the picture to an item that was saved without one', async () => {
    const server = fakeServer();
    const { saver } = open({ kind: drawing, data: { lines: ['old'] }, server });
    saver.complete({ ...ITEM, imageStale: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(server.update.mock.calls).toEqual([
      [{ itemId: ITEM.id, imageDrawingId: 'drw_1', basedOnUpdatedAt: ITEM.updatedAt }],
    ]);
  });

  it('does not wait for a picture that never comes', async () => {
    const server = fakeServer();
    const kind = { ...drawing, toImage: () => new Promise<never>(() => {}) };
    const { saver } = open({ kind, data: { lines: ['old'] }, server });
    saver.changed(() => ({ lines: ['new'] }));
    let isDone = false;
    void saver.saveAll().then(() => {
      isDone = true;
    });
    await vi.advanceTimersByTimeAsync(7_000);
    expect([isDone, server.update.mock.calls.length]).toEqual([false, 1]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect([isDone, server.update.mock.calls.length]).toEqual([true, 1]);
  });

  it('keeps a picture that takes long, though nobody waits for it any more', async () => {
    const server = fakeServer();
    const picture = Promise.withResolvers<Blob>();
    const { saver, close } = open({ kind: { ...drawing, toImage: () => picture.promise }, server });
    saver.changed(() => ({ lines: ['a'] }));
    const saved = vi.fn();
    void saver.saveAll().then(saved);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(saved).toHaveBeenCalled();
    close();
    picture.resolve(new Blob(['a']));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.update.mock.lastCall).toEqual([
      { itemId: ITEM.id, imageDrawingId: 'drw_1', basedOnUpdatedAt: '2026-12-21T00:00:01.000Z' },
    ]);
  });

  it('gives the plugin only copies of what it has', async () => {
    const server = fakeServer();
    const kind: ItemKind = {
      ...drawing,
      toMarkdown: ({ lines }) => (lines as string[]).sort().join(),
      isEmpty: ({ lines }) => (lines as string[]).splice(0).length === 0,
    };
    const { saver } = open({ kind, data: { lines: [] }, server });
    const mine = { lines: ['b', 'a'] };
    saver.changed(() => mine);
    await saver.save();
    expect(server.update.mock.calls[0]![0]).toMatchObject({
      data: '{"lines":["b","a"]}',
      markdown: 'a,b',
    });
    expect(server.update.mock.calls[0]![0].isEmpty).toBeUndefined();
    expect(mine).toEqual({ lines: ['b', 'a'] });
  });

  it('says so when nothing is left in it', async () => {
    const server = fakeServer();
    const { saver } = open({ kind: drawing, data: { lines: ['a'] }, server });
    saver.changed(() => ({ lines: ['b'] }));
    await saver.save();
    saver.changed(() => ({ lines: [] }));
    await saver.save();
    expect(server.update.mock.calls.map(([input]) => input.isEmpty)).toEqual([undefined, true]);
  });

  it('knows whether there is anything in it', () => {
    expect(open().saver.isEmpty).toBe(true);
    // Nothing says when a deck is empty, so one that was saved is not.
    expect(open({ data: { cards: [] } }).saver.isEmpty).toBe(false);
    const { saver } = open({ kind: drawing, data: { lines: ['one'] } });
    expect(saver.isEmpty).toBe(false);
    expect(saver.wasChanged).toBe(false);
    saver.changed(() => ({ lines: [] }));
    expect(saver.isEmpty).toBe(true);
    expect(saver.wasChanged).toBe(true);
  });
});

describe('what the tutor changes in an open item', () => {
  const cards = (data: ItemData | null) => (data?.cards as string[] | undefined) ?? [];
  const add = (card: string) => (data: ItemData | null) => ({ cards: [...cards(data), card] });
  const saveByTutor = () => vi.fn<SaveMade>(async () => ITEM);
  const lastSaved = (server: ReturnType<typeof fakeServer>) =>
    server.update.mock.lastCall?.[0].data ?? null;

  it('is saved together with what the learner did that was not', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    const save = saveByTutor();
    await saver.changeFromOutside('tutor', add('tutor'), save);
    expect(save.mock.calls).toEqual([
      [
        { data: '{"cards":["a","mine","tutor"]}', dataVersion: 1, markdown: 'a\nmine\ntutor' },
        { data: '{"cards":["a","mine"]}', dataVersion: 1, markdown: 'a\nmine' },
      ],
    ]);
    // Nothing is left to save.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update).not.toHaveBeenCalled();
    expect(saver.restarted()).toEqual({ cards: ['a', 'mine', 'tutor'] });
  });

  it('is saved with that also while a save of the learner’s is on its way, which can fail', async () => {
    const server = fakeServer();
    const { promise, reject } = Promise.withResolvers<PluginItem>();
    server.update.mockReturnValueOnce(promise);
    const { saver } = open({ data: { cards: ['a'] }, server });
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    const saving = saver.save();
    await vi.advanceTimersByTimeAsync(0);
    const save = saveByTutor();
    const changing = saver.changeFromOutside('tutor', add('tutor'), save);
    reject(new Error('offline'));
    await expect(saving).rejects.toThrow('offline');
    await changing;
    // Without it, Undo would go back to before what the learner did.
    expect(save.mock.calls[0]![1]).toMatchObject({ data: '{"cards":["a","mine"]}' });
  });

  it('is only on screen once it is saved, and not at all when that fails', async () => {
    const server = fakeServer();
    const screen = { show: vi.fn(() => null), restart: vi.fn() };
    const { saver } = open({ data: { cards: ['a'] }, server, screen });
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    const failed = saver.changeFromOutside('tutor', add('tutor'), async () => {
      throw new Error('Stopped.');
    });
    await expect(failed).rejects.toThrow('Stopped.');
    expect(screen.show).not.toHaveBeenCalled();
    expect(screen.restart).not.toHaveBeenCalled();
    // What the learner did is saved all the same.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lastSaved(server)).toBe('{"cards":["a","mine"]}');
  });

  it('keeps what the learner does while it is saved, and saves both', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    const { promise, resolve } = Promise.withResolvers<PluginItem>();
    const changing = saver.changeFromOutside('tutor', add('tutor'), () => promise);
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    // Its own save waits: without the tutor's, it would take that out again.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update).not.toHaveBeenCalled();
    resolve(ITEM);
    await changing;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lastSaved(server)).toBe('{"cards":["a","mine","tutor"]}');
  });

  it('keeps what the learner does meanwhile, also of a view that says it with one function', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    let mine = ['a', 'b'];
    const read = () => ({ cards: mine });
    saver.changed(read);
    const { promise, resolve } = Promise.withResolvers<PluginItem>();
    const changing = saver.changeFromOutside('tutor', add('tutor'), () => promise);
    mine = ['a', 'b', 'c'];
    saver.changed(read);
    resolve(ITEM);
    await changing;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lastSaved(server)).toBe('{"cards":["a","b","c","tutor"]}');
  });

  it('goes on top of what the view says until it has started again', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    await saver.changeFromOutside('tutor', add('one'), saveByTutor());
    await saver.changeFromOutside('tutor', add('two'), saveByTutor());
    // The old view, for example when a field it had is left.
    saver.changed(() => ({ cards: ['a', 'typed'] }));
    await saver.save();
    expect(lastSaved(server)).toBe('{"cards":["a","typed","one","two"]}');
    expect(saver.restarted()).toEqual({ cards: ['a', 'typed', 'one', 'two'] });

    saver.changed(() => ({ cards: ['b'] }));
    await saver.save();
    expect(lastSaved(server)).toBe('{"cards":["b"]}');
  });

  it('is put in by a view that can, which may have more in it by then', async () => {
    const server = fakeServer();
    const onScreen = ['a', 'being drawn'];
    const screen: ItemScreen = {
      show: (after, before) => {
        onScreen.push(...cards(after).filter((card) => !cards(before).includes(card)));
        return { cards: [...onScreen] };
      },
      restart: vi.fn(),
    };
    const { saver } = open({ data: { cards: ['a'] }, server, screen });
    await saver.changeFromOutside('tutor', add('tutor'), saveByTutor());
    expect(onScreen).toEqual(['a', 'being drawn', 'tutor']);
    expect(screen.restart).not.toHaveBeenCalled();
    saver.changed(() => ({ cards: [...onScreen] }));
    await saver.save();
    // The view says what it shows, which nobody but the tutor changed.
    expect(server.update).not.toHaveBeenCalled();

    onScreen.push('mine');
    saver.changed(() => ({ cards: [...onScreen] }));
    await saver.save();
    expect(lastSaved(server)).toBe('{"cards":["a","being drawn","tutor","mine"]}');
  });

  it('is not taken for the work of the learner when the view repeats it', async () => {
    const screen: ItemScreen = { show: (after) => after, restart: () => undefined };
    const { saver } = open({ data: { cards: ['a'] }, screen });
    await saver.changeFromOutside('tutor', add('one'), saveByTutor());
    saver.changed(() => ({ cards: ['a', 'one'] }));
    const save = saveByTutor();
    await saver.changeFromOutside('tutor', add('two'), save);
    expect(save.mock.calls[0]![1]).toBeUndefined();
  });

  it('is saved, and says so, also after a save of the learner’s that failed', async () => {
    const server = fakeServer();
    server.update.mockRejectedValueOnce(new Error('offline'));
    const screen: ItemScreen = { show: (after) => after, restart: () => undefined };
    const onStatus = vi.fn();
    const data = { cards: ['a'] };
    const saver = new ItemSaver({ itemId: ITEM.id, kind: deck, data, server, onStatus });
    saver.open(screen);
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await expect(saver.save()).rejects.toThrow('offline');
    expect(onStatus).toHaveBeenLastCalledWith({ isSaving: false, error: 'offline' });

    const save = saveByTutor();
    await saver.changeFromOutside('tutor', add('tutor'), save);
    expect(save.mock.calls[0]![1]).toMatchObject({ data: '{"cards":["a","mine"]}' });
    expect(onStatus).toHaveBeenLastCalledWith({ isSaving: false, error: null });
    // The view repeats what it was given.
    saver.changed(() => ({ cards: ['a', 'mine', 'tutor'] }));
    await saver.save();
    await saver.save();
    expect(server.update).toHaveBeenCalledTimes(1);
  });

  it('makes sure of what the server has once a change failed that can be saved all the same', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    const lost = async () => {
      throw new Error('offline');
    };
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await saver.save();
    // They took it out again, and that went to the server with the change whose answer got lost.
    saver.changed(() => ({ cards: ['a'] }));
    await expect(saver.changeFromOutside('tutor', add('tutor'), lost)).rejects.toThrow('offline');
    // Now it is as it was sent last, but the server does not have that any more.
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    server.update.mockClear();
    await saver.save();
    expect(lastSaved(server)).toBe('{"cards":["a","mine"]}');

    // The same when it may have put another version in place.
    await expect(saver.trade(lost)).rejects.toThrow('offline');
    server.update.mockClear();
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await saver.save();
    expect(lastSaved(server)).toBe('{"cards":["a","mine"]}');
    // Once is enough.
    server.update.mockClear();
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await saver.save();
    expect(server.update).not.toHaveBeenCalled();
  });

  it('makes place for another version, once what the learner did last is saved', async () => {
    const server = fakeServer();
    const screen = { show: vi.fn(() => null), restart: vi.fn() };
    const { saver } = open({ data: { cards: ['a'] }, server, screen });
    await saver.changeFromOutside('tutor', add('tutor'), saveByTutor());
    expect(saver.wasChangedByTutor).toBe(true);
    saver.changed(() => ({ cards: ['a', 'tutor', 'mine'] }));
    const order: string[] = [];
    server.update.mockImplementationOnce(async () => {
      order.push('saved');
      return ITEM;
    });
    await saver.trade(async () => {
      order.push('traded');
      return { item: ITEM, data: { cards: ['a'] } };
    });
    expect(order).toEqual(['saved', 'traded']);
    expect(saver.restarted()).toEqual({ cards: ['a'] });

    // Nothing is traded when that can't be saved.
    saver.changed(() => ({ cards: ['a', 'more'] }));
    server.update.mockRejectedValueOnce(new Error('offline'));
    const trade = vi.fn();
    await expect(saver.trade(trade)).rejects.toThrow('offline');
    expect(trade).not.toHaveBeenCalled();
    expect(saver.restarted()).toEqual({ cards: ['a', 'more'] });
  });

  it('keeps what the learner does while the versions change places', async () => {
    const server = fakeServer();
    let onScreen = ['a', 'tutor', 'mine'];
    // As a board: what it does not know from before stays.
    const show = vi.fn<ItemScreen['show']>((after, before) => {
      const known = [...cards(after), ...cards(before)];
      onScreen = [...cards(after), ...onScreen.filter((card) => !known.includes(card))];
      return { cards: onScreen };
    });
    const data = { cards: ['a', 'tutor'] };
    const { saver } = open({ data, server, screen: { show, restart: () => undefined } });
    const draw = (card: string) => {
      onScreen = [...onScreen, card];
      saver.changed(() => ({ cards: onScreen }));
    };
    // Saved with the version that is put away.
    draw('first');
    const saving = Promise.withResolvers<PluginItem>();
    server.update.mockImplementationOnce(() => saving.promise);
    const item = { ...ITEM, tutorChange: 'out' as const };
    const traded = Promise.withResolvers<{ item: PluginItem; data: ItemData }>();
    const trading = saver.trade(() => traded.promise);
    await vi.advanceTimersByTimeAsync(0);
    // After the click, so in neither version, also when saving the last one takes long.
    draw('second');
    await vi.advanceTimersByTimeAsync(1_000);
    saving.resolve(ITEM);
    await vi.advanceTimersByTimeAsync(0);
    draw('third');
    traded.resolve({ item, data: { cards: ['a'] } });
    await trading;
    await saver.save();
    expect(onScreen).toEqual(['a', 'second', 'third']);
    expect(server.update.mock.calls.map(([input]) => input.data)).toEqual([
      '{"cards":["a","tutor","mine","first"]}',
      '{"cards":["a","second","third"]}',
    ]);
    expect(saver.tutorChange).toBeNull();
  });

  it('is not brought back by a view that says once more what it had', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    await saver.changeFromOutside('tutor', add('tutor'), saveByTutor());
    expect(saver.restarted()).toEqual({ cards: ['a', 'tutor'] });
    const repeat = () => saver.changed(() => ({ cards: ['a', 'tutor'] }));
    const other = { item: ITEM, data: { cards: ['a'] } };
    // While the server puts the other version in place, and before the view starts again.
    await saver.trade(async () => {
      repeat();
      return other;
    });
    repeat();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.update).not.toHaveBeenCalled();
    expect(saver.restarted()).toEqual({ cards: ['a'] });

    // What the learner does in the old view is kept, also when they take that back.
    await saver.trade(async () => ({ item: ITEM, data: { cards: ['b'] } }));
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await saver.save();
    saver.changed(() => ({ cards: ['a'] }));
    await saver.save();
    expect(server.update.mock.calls.map(([input]) => input.data)).toEqual([
      '{"cards":["a","mine"]}',
      '{"cards":["a"]}',
    ]);
  });

  it('stays as it is when the learner has to be asked first', async () => {
    const screen = { show: vi.fn(() => null), restart: vi.fn() };
    const { saver } = open({ data: { cards: ['a'] }, screen });
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    expect(await saver.trade(async () => null)).toBe(false);
    expect(screen.restart).not.toHaveBeenCalled();
    expect(saver.restarted()).toEqual({ cards: ['a', 'mine'] });
  });

  it('takes the tutor’s change out of what a view still says from before, where it can', async () => {
    const server = fakeServer();
    const kind = { ...deck, carryOver: carryCards };
    const { saver } = open({ kind, data: { cards: ['a', 'tutor'] }, server });
    await saver.trade(async () => ({ item: ITEM, data: { cards: ['a'] } }));
    // Typed in the old view, before it started again.
    saver.changed(() => ({ cards: ['a', 'tutor', 'mine'] }));
    expect(saver.restarted()).toEqual({ cards: ['a', 'mine'] });
    await saver.save();
    expect(server.update.mock.lastCall?.[0].data).toBe('{"cards":["a","mine"]}');
  });

  it('is found where it is open, and nowhere once that is closed', () => {
    const { saver, close } = open();
    expect(openItem(ITEM.id)).toBe(saver);
    const other = open();
    close();
    expect(openItem(ITEM.id)).toBe(other.saver);
    other.close();
    expect(openItem(ITEM.id)).toBeNull();
  });

  it('is gone when everything in the item is replaced', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    await saver.changeFromOutside('tutor', add('tutor'), saveByTutor());
    await saver.replace({ cards: ['a'] });
    expect(lastSaved(server)).toBe('{"cards":["a"]}');
  });

  it('is there again when that could not be saved, as it is still on screen', async () => {
    const server = fakeServer();
    const { saver } = open({ data: { cards: ['a'] }, server });
    saver.changed(() => ({ cards: ['a', 'mine'] }));
    await saver.save();
    server.update.mockRejectedValueOnce(new Error('No connection.'));
    await expect(saver.replace({ cards: ['a'] })).rejects.toThrow('No connection.');
    await saver.changeFromOutside('tutor', add('tutor'), saveByTutor());
    expect(saver.restarted()).toEqual({ cards: ['a', 'mine', 'tutor'] });
  });
});
