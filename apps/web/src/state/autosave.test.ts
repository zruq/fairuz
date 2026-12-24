import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  Autosave,
  leaveOnceSaved,
  registerEditor,
  saveAllEditors,
  saveLater,
  saveUnsaved,
  withoutSaving,
} from './autosave.ts';

/** A save that stays open until it is told how it went. */
function setup() {
  const saves: { resolve: () => void; reject: (err: Error) => void }[] = [];
  const save = vi.fn(() => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    saves.push({ resolve, reject });
    return promise;
  });
  return { saves, save, autosave: new Autosave('note:1', save, 500) };
}

describe('Autosave', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('saves once, a moment after the last change', async () => {
    const { save, autosave } = setup();
    autosave.touch();
    await vi.advanceTimersByTimeAsync(400);
    autosave.touch();
    await vi.advanceTimersByTimeAsync(400);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  describe('while changes never pause', () => {
    /** One in every 100 ms, as long as this. */
    const change = async (autosave: Autosave, ms: number) => {
      for (let i = 0; i < ms; i += 100) {
        autosave.touch();
        await vi.advanceTimersByTimeAsync(100);
      }
    };

    it('saves every few seconds, and a moment after the last one', async () => {
      const save = vi.fn(async () => undefined);
      const autosave = new Autosave('note:1', save, 500);
      await change(autosave, 4_900);
      expect(save).not.toHaveBeenCalled();
      await change(autosave, 10_300);
      expect(save).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(500);
      expect(save).toHaveBeenCalledTimes(4);
      // It counts anew from there.
      await change(autosave, 4_900);
      expect(save).toHaveBeenCalledTimes(4);
    });

    it.each([
      ['5 s', 100, 10],
      ['20 s', 1_000, 10],
      // However long it takes.
      ['60 s', 10_000, 10],
      // The window goes on while the server takes its time.
      ['5 s', 100, 3_000],
    ])('waits %s when a save holds up the window for %i ms (%i)', async (wait, still, answers) => {
      const saved: number[] = [];
      const autosave = new Autosave(
        'note:1',
        () => {
          saved.push(performance.now());
          autosave.stoodStill(still);
          return new Promise<void>((done) => setTimeout(done, answers));
        },
        500,
      );
      await change(autosave, 130_000);
      const gaps = saved.slice(1).map((at, i) => Math.round((at - saved[i]!) / 1_000));
      expect(new Set(gaps.map((gap) => `${gap} s`))).toEqual(new Set([wait]));
    });
  });

  it('sends a newer change at once, and is done when the server has that one', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    void autosave.flush();
    autosave.touch();
    let done = false;
    void autosave.flush().then(() => (done = true));
    // Not after the first one: whoever takes the board over next reads it right away.
    expect(save).toHaveBeenCalledTimes(2);
    saves[0]?.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    saves[1]?.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('keeps what it could not save for the next flush', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    const failed = autosave.flush();
    saves[0]?.reject(new Error('no server'));
    await expect(failed).rejects.toThrow('no server');
    const again = autosave.flush();
    saves[1]?.resolve();
    await again;
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('does not send an older save again when only that one failed', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    const older = autosave.flush();
    autosave.touch();
    const newer = autosave.flush();
    saves[1]?.resolve();
    await newer;
    saves[0]?.reject(new Error('no server'));
    await expect(older).rejects.toThrow('no server');
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('gives up what it could not save once another editor changed the same thing', async () => {
    const closed = setup();
    closed.autosave.touch();
    const failed = closed.autosave.flush();
    closed.saves[0]?.reject(new Error('no server'));
    await expect(failed).rejects.toThrow('no server');
    setup().autosave.touch();
    await closed.autosave.flush();
    expect(closed.save).toHaveBeenCalledTimes(1);
  });

  it('sends what a closed editor could not save when something else saves the same thing', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    const failed = autosave.flush();
    saves[0]?.reject(new Error('no server'));
    await expect(failed).rejects.toThrow('no server');
    const unsaved = saveUnsaved('note:1');
    saves[1]?.resolve();
    await unsaved;
    await saveUnsaved('note:unknown');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('keeps a closed editor until what it held is saved, if it is known what that is', async () => {
    const named = setup();
    const unnamed = setup();
    unnamed.autosave.key = null;
    for (const { autosave, saves } of [named, unnamed]) {
      const unregister = registerEditor(autosave.flush);
      autosave.touch();
      const left = leaveOnceSaved(autosave, unregister);
      saves[0]?.reject(new Error('no server'));
      await left;
    }
    const all = saveAllEditors();
    named.saves[1]?.resolve();
    await all;
    expect(named.save).toHaveBeenCalledTimes(2);
    expect(unnamed.save).toHaveBeenCalledTimes(1);
  });

  it('is found under the name that the thing got meanwhile', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    const failed = autosave.flush();
    saves[0]?.reject(new Error('no server'));
    await expect(failed).rejects.toThrow('no server');
    autosave.key = 'note:2';
    await saveUnsaved('note:1');
    expect(save).toHaveBeenCalledTimes(1);
    const unsaved = saveUnsaved('note:2');
    saves[1]?.resolve();
    await unsaved;
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('forgets a failed save that was taken back while it was under way', async () => {
    const { save, saves, autosave } = setup();
    autosave.touch();
    const failed = autosave.flush();
    autosave.cancel();
    saves[0]?.reject(new Error('no server'));
    await expect(failed).rejects.toThrow('no server');
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('saves nothing after it was cancelled', async () => {
    const { save, autosave } = setup();
    autosave.touch();
    autosave.cancel();
    await vi.advanceTimersByTimeAsync(1_000);
    await autosave.flush();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('withoutSaving', () => {
  const failing = () => Promise.reject(new Error('Not deleted.'));

  it('saves what waited when it could not be deleted, unless another editor has it by then', async () => {
    const old = new Autosave('note:gone', vi.fn(), 500);
    old.touch();
    await expect(withoutSaving(['note:gone'], failing)).rejects.toThrow('Not deleted.');
    expect(old.isUnsaved).toBe(true);

    const newer = new Autosave('note:gone', vi.fn(), 500);
    const deleting = withoutSaving(['note:gone'], async () => {
      newer.touch();
      return failing();
    });
    await expect(deleting).rejects.toThrow('Not deleted.');
    expect([old.isUnsaved, newer.isUnsaved]).toEqual([false, true]);
    newer.cancel();
    newer.release();
  });
});

describe('saveLater', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('saves once: after the delay, or before the window closes', async () => {
    const save = vi.fn(async () => undefined);
    saveLater(save, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(save).toHaveBeenCalledTimes(1);
    await saveAllEditors();
    expect(save).toHaveBeenCalledTimes(1);

    saveLater(save, 1_000);
    await saveAllEditors();
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('saves nothing once it was dropped', async () => {
    const save = vi.fn(async () => undefined);
    saveLater(save, 1_000)();
    await saveAllEditors();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('saveAllEditors', () => {
  it('waits for every open editor, one that fails included, and forgets closed ones', async () => {
    const saved: string[] = [];
    const flush = async () => {
      await Promise.resolve();
      saved.push('kept');
    };
    const unregister = [
      registerEditor(() => Promise.reject(new Error('no server'))),
      registerEditor(flush),
    ];
    // React's strict mode registers the same editor twice and ends the first one late.
    registerEditor(flush)();
    await saveAllEditors();
    expect(saved).toEqual(['kept']);
    for (const end of unregister) end();
    await saveAllEditors();
    expect(saved).toEqual(['kept']);
  });
});
