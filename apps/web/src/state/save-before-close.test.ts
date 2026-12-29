import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addPlugins } from '../plugins/plugins.ts';
import { Autosave, registerEditor } from './autosave.ts';
import { saveAndClose, saveBeforeClose } from './save-before-close.ts';
import { followWork, saveAll, untilSaved } from './work-under-way.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

/** Stands in for a focused text field. */
class Field {
  blur = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal('HTMLElement', Field);
  vi.stubGlobal('document', { activeElement: null });
});
afterEach(() => vi.unstubAllGlobals());

describe('saveBeforeClose', () => {
  it('leaves the focused field and waits for every open editor before it asks the server', async () => {
    const field = new Field();
    vi.stubGlobal('document', { activeElement: field });
    const log: string[] = [];
    field.blur.mockImplementation(() => log.push('title'));
    const unregister = registerEditor(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      log.push('quiz answers');
    });
    await saveBeforeClose({ ping: async () => log.push('ping') });
    unregister();
    const once = ['title', 'quiz answers', 'ping'];
    expect(log).toEqual([...once, ...once]);
  });

  it('sends a save again that was lost with the server it was sent to', async () => {
    const save = vi.fn(async () => undefined);
    save.mockRejectedValueOnce(new Error('closed'));
    const autosave = new Autosave('note:1', save, 500);
    autosave.touch();
    const unregister = registerEditor(autosave.flush);
    // The next server answers it.
    await saveBeforeClose({ ping: async () => undefined });
    unregister();
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.dirty).toBe(false);
  });

  describe('with work that nobody sends again', () => {
    const client = { ping: async () => undefined };
    const save = (ms: number, { fails = false, by }: { fails?: boolean; by?: string } = {}) =>
      untilSaved(
        new Promise<void>((done, fail) => {
          setTimeout(() => (fails ? fail(new Error('No.')) : done()), ms);
        }),
        by,
      );
    /** As a plugin with a mistake in it does. */
    const goOn = (how?: Parameters<typeof save>[1]) => {
      let isStopped = false;
      void (async () => {
        while (!isStopped) await save(10, how).catch(() => undefined);
      })();
      return () => {
        isStopped = true;
        return vi.advanceTimersByTimeAsync(100);
      };
    };
    const saving = async (
      without?: string,
      on: { ping: () => Promise<void> } = client,
      work?: ReturnType<typeof followWork>,
    ) => {
      const start = performance.now();
      const isSaved = saveBeforeClose(on, { without, work });
      let tookMs = 0;
      void isSaved.then(() => {
        tookMs = performance.now() - start;
      });
      await vi.advanceTimersByTimeAsync(20_000);
      return { isSaved: await isSaved, tookMs };
    };
    let hours = 0;
    beforeEach(() => {
      vi.useFakeTimers();
      // What the window was kept for in the test before is long ago. The clock begins anew each time.
      vi.advanceTimersByTime(++hours * 60 * 60_000);
    });
    afterEach(() => vi.useRealTimers());

    it('says that some of it got lost, once', async () => {
      save(5, { fails: true }).catch(() => undefined);
      expect((await saving()).isSaved).toBe(false);
      expect((await saving()).isSaved).toBe(true);
      // Also what was over before, which they heard of then.
      save(1, { fails: true }).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect((await saving()).isSaved).toBe(true);
      save(5, { fails: true }).catch(() => undefined);
      expect((await saving()).isSaved).toBe(false);
    });

    it('counts what got lost since whoever called it began', async () => {
      const work = followWork();
      save(5, { fails: true }).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(10);
      expect((await saving()).isSaved).toBe(true);
      expect((await saving(undefined, client, work)).isSaved).toBe(false);
    });

    it('waits for one after the other', async () => {
      const saved: number[] = [];
      void (async () => {
        for (let i = 1; i <= 6; i++) {
          await save(300);
          saved.push(i);
        }
      })();
      expect((await saving()).isSaved).toBe(true);
      expect(saved).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('lets the window go after a while when it never ends', async () => {
      const stop = goOn();
      const { isSaved, tookMs } = await saving();
      expect(isSaved).toBe(true);
      expect(tookMs).toBeLessThan(5_500);
      await stop();
    });

    it('is waited for as well where the tutor looks at it next, and not for ever', async () => {
      const done = vi.fn();
      void save(300);
      void saveAll().then(done);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toHaveBeenCalledOnce();
      const stop = goOn();
      void saveAll().then(done);
      await vi.advanceTimersByTimeAsync(5_500);
      expect(done).toHaveBeenCalledTimes(2);
      await stop();
    });

    describe('goes by one clock, whatever hangs', () => {
      const stops: Array<() => void> = [];
      const endless = () => new Promise<void>((resolve) => stops.push(resolve));
      afterEach(async () => {
        for (const stop of stops.splice(0)) stop();
        await vi.advanceTimersByTimeAsync(0);
      });
      const work = (by: string) => void untilSaved(endless(), by);
      const editor = (by?: string) => void stops.push(registerEditor(endless, by));

      it.each<{ what: string; hang: () => void; hasServer?: boolean; mayGo: boolean; ms: number }>([
        { what: 'nothing', hang: () => undefined, mayGo: true, ms: 0 },
        { what: 'what a plugin saves', hang: () => work('timer'), mayGo: true, ms: 5_000 },
        { what: 'what the one turned off saves', hang: () => work('off'), mayGo: true, ms: 0 },
        { what: 'a view of the one turned off', hang: () => editor('off'), mayGo: true, ms: 0 },
        // Something of the learner's is in these.
        { what: 'a view of another one', hang: () => editor('timer'), mayGo: false, ms: 8_000 },
        { what: 'an editor of ours', hang: () => editor(), mayGo: false, ms: 8_000 },
        { what: 'the server', hang: () => undefined, hasServer: false, mayGo: false, ms: 8_000 },
        {
          what: 'all of it',
          hang: () => [work('timer'), work('off'), editor('off'), editor('timer'), editor()],
          hasServer: false,
          mayGo: false,
          ms: 8_000,
        },
      ])('$what', async ({ hang, hasServer = true, mayGo, ms }) => {
        hang();
        // They go on typing for as long as the window is there.
        const start = performance.now();
        const typed = () => performance.now() - start;
        let savedUntil = 0;
        stops.push(registerEditor(async () => void (savedUntil = typed())));
        const { isSaved, tookMs } = await saving('off', hasServer ? client : { ping: endless });
        expect(isSaved).toBe(mayGo);
        expect(tookMs).toBeGreaterThanOrEqual(ms);
        expect(tookMs).toBeLessThan(ms + 100);
        // What they typed goes after all that was waited for.
        expect(savedUntil).toBeGreaterThanOrEqual(Math.min(ms, 5_000));
      });
    });

    it('is no reason to stay a second time when it fails again and again', async () => {
      const stop = goOn({ fails: true });
      expect((await saving()).isSaved).toBe(false);
      expect((await saving()).isSaved).toBe(true);
      await stop();
    });

    it('is no reason to stay when it is of the plugin that is turned off', async () => {
      const stops = [goOn({ by: 'counter' }), goOn({ by: 'counter', fails: true })];
      const unregister = registerEditor(() => Promise.reject(new Error('No.')), 'counter');
      const { isSaved, tookMs } = await saving('counter');
      expect(isSaved).toBe(true);
      expect(tookMs).toBeLessThan(500);
      // But of another one it is.
      expect((await saving('other')).isSaved).toBe(false);
      unregister();
      for (const stop of stops) await stop();
    });

    it('has what is typed meanwhile saved as well', async () => {
      const log: string[] = [];
      let typed = 'one';
      const unregister = registerEditor(async () => void log.push(typed));
      void save(2_000);
      const isSaved = saving();
      setTimeout(() => {
        typed = 'one two';
      }, 1_000);
      expect((await isSaved).isSaved).toBe(true);
      expect(log.at(-1)).toBe('one two');
      unregister();
    });
  });

  it('does not wait without a server', async () => {
    const flush = vi.fn(() => new Promise<void>(() => undefined));
    const unregister = registerEditor(flush);
    await saveBeforeClose(null);
    unregister();
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

describe('saveAndClose', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('saves again when the server stops on the way, and keeps the page from reloading', async () => {
    // Loaded anew: a window that is closing stays so, also for the next test.
    vi.resetModules();
    const { isWindowClosing, saveAndClose } = await import('./save-before-close.ts');
    const { registerEditor } = await import('./autosave.ts');
    const { workbenchStore } = await import('./workbench-store.ts');
    const log: string[] = [];
    const ping = vi.fn(async () => log.push('ping'));
    ping.mockRejectedValueOnce(new Error('closed'));
    vi.spyOn(workbenchStore, 'getState').mockReturnValue({
      ...workbenchStore.getState(),
      rpcClient: { ping } as unknown as RpcClientLike,
    });
    const unregister = registerEditor(async () => void log.push('save'));
    expect(isWindowClosing()).toBe(false);
    await saveAndClose();
    unregister();
    expect(log).toEqual(['save', 'save', 'ping', 'save', 'ping']);
    expect(isWindowClosing()).toBe(true);
  });

  it('is done before the shell ends the window, also when the server never answers again', async () => {
    vi.useFakeTimers();
    const never = () => new Promise<never>(() => undefined);
    const ping = vi.fn<() => Promise<unknown>>(never);
    ping.mockRejectedValueOnce(new Error('closed'));
    const pluginsClosed = vi.fn(never);
    vi.spyOn(workbenchStore, 'getState').mockReturnValue({
      ...workbenchStore.getState(),
      rpcClient: { ping, pluginsClosed } as unknown as RpcClientLike,
    });
    addPlugins([null]);
    const done = vi.fn();
    void saveAndClose().then(done);
    await vi.advanceTimersByTimeAsync(9_100);
    expect(pluginsClosed).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });
});
