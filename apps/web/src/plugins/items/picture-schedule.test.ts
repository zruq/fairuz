import { describe, expect, it, vi } from 'vite-plus/test';
import { createPictureSchedule } from './picture-schedule.ts';

function fakeTimers() {
  let nextId = 1;
  const tasks = new Map<number, { cb: () => void; ms: number }>();
  return {
    timers: {
      setTimeout(cb: () => void, ms: number) {
        const id = nextId++;
        tasks.set(id, { cb, ms });
        return id;
      },
      clearTimeout(id: number) {
        tasks.delete(id);
      },
    },
    pendingCount: () => tasks.size,
    flushAll() {
      const due = [...tasks.entries()];
      tasks.clear();
      for (const [, task] of due) task.cb();
    },
    lastDelay: () => [...tasks.values()].at(-1)?.ms,
  };
}

describe('createPictureSchedule', () => {
  it('debounces scheduled runs and clears pending timer on cancel', () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    const first = vi.fn(async () => {});
    const second = vi.fn(async () => {});

    schedule.schedule(first, 1500);
    schedule.schedule(second, 1500);
    expect(f.pendingCount()).toBe(1);
    expect(f.lastDelay()).toBe(1500);

    f.flushAll();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    schedule.schedule(first, 1500);
    schedule.cancel();
    expect(f.pendingCount()).toBe(0);
    f.flushAll();
    expect(first).not.toHaveBeenCalled();
  });

  it('invalidates an in-flight run when cancelled or superseded', async () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    let resolveStep!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveStep = resolve;
    });
    const observed: boolean[] = [];

    schedule.schedule(async (isCancelled) => {
      observed.push(isCancelled());
      await gate;
      observed.push(isCancelled());
    }, 1500);

    f.flushAll();
    expect(observed).toEqual([false]);

    // Cancel while the run is awaiting.
    schedule.cancel();
    resolveStep();
    await Promise.resolve();
    expect(observed).toEqual([false, true]);

    // Superseding schedule also invalidates a prior in-flight run.
    let resolveSecond!: () => void;
    const gate2 = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    const observed2: boolean[] = [];
    schedule.schedule(async (isCancelled) => {
      observed2.push(isCancelled());
      await gate2;
      observed2.push(isCancelled());
    }, 1500);
    f.flushAll();
    schedule.schedule(async () => {}, 1500);
    resolveSecond();
    await Promise.resolve();
    expect(observed2).toEqual([false, true]);
  });

  it('swallows rejections from a picture that could not be made', async () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    schedule.schedule(async () => {
      throw new Error('snapshot failed');
    }, 1500);
    expect(() => f.flushAll()).not.toThrow();
    await Promise.resolve();
  });

  it('makes a picture that waits at once, for who asks for it', async () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    schedule.schedule(run, 1500);
    let isThere = false;
    const flushed = schedule.flush().then(() => (isThere = true));
    expect(run).toHaveBeenCalledOnce();
    expect(f.pendingCount()).toBe(0);
    await Promise.resolve();
    expect(isThere).toBe(false);
    finish();
    await flushed;
    expect(isThere).toBe(true);

    // Nothing waits any more.
    await schedule.flush();
    expect(run).toHaveBeenCalledOnce();
  });

  it('waits for the newest picture when one takes the place of another', async () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    let finish = () => {};
    schedule.schedule(() => new Promise<void>((resolve) => (finish = resolve)), 1500);
    const flushed = schedule.flush();
    const newest = vi.fn(async () => {});
    schedule.schedule(newest, 1500);
    finish();
    await flushed;
    expect(newest).toHaveBeenCalledOnce();
    expect(f.pendingCount()).toBe(0);
  });

  it('does not make a picture that was called off', async () => {
    const f = fakeTimers();
    const schedule = createPictureSchedule(f.timers);
    const run = vi.fn(async () => {});
    schedule.schedule(run, 1500);
    schedule.cancel();
    await schedule.flush();
    expect(run).not.toHaveBeenCalled();
  });
});
