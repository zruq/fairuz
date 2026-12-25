import { describe, expect, it, vi } from 'vite-plus/test';
import { createItemLeaseRegistry } from './item-lease.ts';

describe('createItemLeaseRegistry', () => {
  it('grants the lease to whoever asks last and releases the previous holder', () => {
    const registry = createItemLeaseRegistry();
    const releaseTabCb = vi.fn();
    const releaseInlineCb = vi.fn();

    const releaseTab = registry.acquire('pi_1', {
      id: 'tab:1',
      label: 'Scratchpad',
      release: releaseTabCb,
    });
    expect(registry.holderOf('pi_1')).toEqual({ id: 'tab:1', label: 'Scratchpad' });

    const releaseInline = registry.acquire('pi_1', {
      id: 'inline:1',
      label: 'Lecture 1',
      release: releaseInlineCb,
    });
    expect(releaseTabCb).toHaveBeenCalledTimes(1);
    expect(releaseInlineCb).not.toHaveBeenCalled();
    expect(registry.holderOf('pi_1')).toEqual({ id: 'inline:1', label: 'Lecture 1' });

    // Stale release from the evicted tab does not clear the inline holder.
    releaseTab();
    expect(registry.holderOf('pi_1')).toEqual({ id: 'inline:1', label: 'Lecture 1' });

    // Active release clears the lease.
    releaseInline();
    expect(registry.holderOf('pi_1')).toBeNull();
  });

  it('re-acquiring with the same holder id updates label without releasing itself', () => {
    const registry = createItemLeaseRegistry();
    const releaseCb = vi.fn();

    registry.acquire('pi_1', { id: 'tab:1', label: 'Old', release: releaseCb });
    const unsub = registry.acquire('pi_1', { id: 'tab:1', label: 'New', release: releaseCb });
    expect(releaseCb).not.toHaveBeenCalled();
    expect(registry.holderOf('pi_1')).toEqual({ id: 'tab:1', label: 'New' });

    unsub();
    expect(registry.holderOf('pi_1')).toBeNull();
  });

  it('notifies subscribers on acquire and release, supports unsubscribe, and handles independent items', () => {
    const registry = createItemLeaseRegistry();
    const events: Array<{ itemId: string; id: string | null }> = [];
    const unsubscribe = registry.subscribe((itemId, holder) => {
      events.push({ itemId, id: holder?.id ?? null });
    });

    const releaseA = registry.acquire('pi_a', { id: 'a', label: 'A', release: () => {} });
    const releaseB = registry.acquire('pi_b', { id: 'b', label: 'B', release: () => {} });
    releaseA();
    unsubscribe();
    releaseB();

    expect(events).toEqual([
      { itemId: 'pi_a', id: 'a' },
      { itemId: 'pi_b', id: 'b' },
      { itemId: 'pi_a', id: null },
    ]);
    expect(registry.holderOf('pi_b')).toBeNull();
  });

  it('records the new holder before invoking previous.release so losers see themselves evicted', () => {
    const registry = createItemLeaseRegistry();
    let seenDuringRelease: string | null = null;

    registry.acquire('pi_1', {
      id: 'first',
      label: 'First',
      release: () => {
        seenDuringRelease = registry.holderOf('pi_1')?.id ?? null;
      },
    });
    registry.acquire('pi_1', {
      id: 'second',
      label: 'Second',
      release: () => {},
    });

    expect(seenDuringRelease).toBe('second');
  });
});
