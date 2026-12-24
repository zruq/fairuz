import { type PluginItem, PluginItemClientIdSchema } from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { whiteboards } from '../../../plugins/testing/ours.ts';
import {
  breakoutWidth,
  clampItemHeight,
  createOpenItems,
  DEFAULT_ITEM_HEIGHT,
  findDuplicateItems,
  fitsInNote,
  isForItem,
  MAX_ITEM_HEIGHT,
  maxItemHeight,
  MIN_ITEM_HEIGHT,
  newItemId,
  VIEWPORT_RESERVE,
} from './plugin-item-logic.ts';
import { inTurn } from '../../../lib/in-turn.ts';
import { decideItemSync } from './plugin-item-sync.ts';

describe('clampItemHeight', () => {
  it('defaults for invalid values', () => {
    expect(clampItemHeight(undefined)).toBe(DEFAULT_ITEM_HEIGHT);
    expect(clampItemHeight(null)).toBe(DEFAULT_ITEM_HEIGHT);
    expect(clampItemHeight(NaN)).toBe(DEFAULT_ITEM_HEIGHT);
    expect(clampItemHeight(Infinity)).toBe(DEFAULT_ITEM_HEIGHT);
    expect(clampItemHeight('nope')).toBe(DEFAULT_ITEM_HEIGHT);
  });

  it('clamps below min and above max', () => {
    expect(clampItemHeight(50)).toBe(MIN_ITEM_HEIGHT);
    expect(clampItemHeight(360)).toBe(MIN_ITEM_HEIGHT);
    expect(clampItemHeight(2000)).toBe(MAX_ITEM_HEIGHT);
  });

  it('rounds finite numeric values and parses numeric strings', () => {
    expect(clampItemHeight(612.6)).toBe(613);
    expect(clampItemHeight('750')).toBe(750);
  });

  it('respects an optional maxHeight cap without dropping below min', () => {
    expect(clampItemHeight(800, 640)).toBe(640);
    expect(clampItemHeight(800, 400)).toBe(MIN_ITEM_HEIGHT);
    expect(clampItemHeight(600, 2000)).toBe(600);
  });
});

describe('maxItemHeight', () => {
  it('subtracts viewport reserve and clamps to [min, max]', () => {
    expect(maxItemHeight(900)).toBe(900 - VIEWPORT_RESERVE);
    expect(maxItemHeight(1200)).toBe(MAX_ITEM_HEIGHT);
    expect(maxItemHeight(500)).toBe(MIN_ITEM_HEIGHT);
    expect(maxItemHeight(0)).toBe(MAX_ITEM_HEIGHT);
    expect(maxItemHeight(NaN)).toBe(MAX_ITEM_HEIGHT);
  });
});

describe('breakoutWidth', () => {
  it('grows past the text column up to the pane minus gutters, capped', () => {
    expect(breakoutWidth(608, 800)).toBe(752);
    expect(breakoutWidth(608, 2000)).toBe(1040);
  });

  it('is never narrower than the column', () => {
    expect(breakoutWidth(608, 500)).toBe(608);
  });
});

const inNote = whiteboards.items!.board!.inNote!;

describe('fitsInNote', () => {
  it('leaves Excalidraw the width of its desktop layout', () => {
    expect(inNote.minWidth).toBe(730);
    expect(fitsInNote(inNote.minWidth - 1, inNote.minWidth)).toBe(false);
    expect(fitsInNote(inNote.minWidth, inNote.minWidth)).toBe(true);
    expect(fitsInNote(1000, inNote.minWidth)).toBe(true);
  });

  it('returns false for non-positive or non-finite widths', () => {
    expect(fitsInNote(0, 0)).toBe(false);
    expect(fitsInNote(-10, 0)).toBe(false);
    expect(fitsInNote(NaN, 730)).toBe(false);
    expect(fitsInNote(Infinity, 730)).toBe(false);
  });
});

describe('isForItem', () => {
  it('keeps events inside an item that is being edited from the note', () => {
    const target = {
      closest: (sel: string) => (sel === '[data-item-editing="true"]' ? {} : null),
    };
    expect(isForItem(target)).toBe(true);
  });

  it('keeps events in the caption from the note', () => {
    const target = { closest: (sel: string) => (sel === '[data-item-caption]' ? {} : null) };
    expect(isForItem(target)).toBe(true);
  });

  it('leaves events on the picture to the note', () => {
    expect(isForItem({ closest: () => null })).toBe(false);
  });
});

describe('createOpenItems', () => {
  it('finishes the item that was open when another opens in the same note', () => {
    const items = createOpenItems();
    const editor = {};
    const finishA = vi.fn(async () => {});
    const finishB = vi.fn(async () => {});

    items.open(editor, { id: 'a', finish: finishA });
    expect(items.openId(editor)).toBe('a');

    items.open(editor, { id: 'b', finish: finishB });
    expect(finishA).toHaveBeenCalledTimes(1);
    expect(finishB).not.toHaveBeenCalled();
    expect(items.openId(editor)).toBe('b');
  });

  it('keeps different notes independent', () => {
    const items = createOpenItems();
    const note1 = {};
    const note2 = {};
    const finish1 = vi.fn(async () => {});
    items.open(note1, { id: 'a', finish: finish1 });
    items.open(note2, { id: 'b', finish: async () => {} });

    expect(finish1).not.toHaveBeenCalled();
    expect(items.openId(note1)).toBe('a');
    expect(items.openId(note2)).toBe('b');
  });

  it('is closed only by the block that is open', () => {
    const items = createOpenItems();
    const editor = {};
    items.open(editor, { id: 'a', finish: async () => {} });
    items.close(editor, 'other');
    expect(items.openId(editor)).toBe('a');
    items.close(editor, 'a');
    expect(items.openId(editor)).toBeNull();
  });
});

describe('findDuplicateItems & newItemId', () => {
  it('generates client IDs matching PluginItemClientIdSchema', () => {
    for (let i = 0; i < 5; i++) {
      expect(PluginItemClientIdSchema.safeParse(newItemId()).success).toBe(true);
    }
  });

  it('keeps the original surviving copy and assigns new IDs + copyOf to duplicates', () => {
    let seq = 0;
    const makeId = () => `pi_00000000000${++seq}`;

    // Copy/paste below original: original shifted from pos 10 -> 10, copy inserted at 30.
    const dupBelow = findDuplicateItems(
      [{ pos: 10, itemId: 'pi_aaa' }],
      [
        { pos: 10, itemId: 'pi_aaa' },
        { pos: 30, itemId: 'pi_aaa' },
      ],
      (pos) => ({ pos, deleted: false }),
      makeId,
    );
    expect(dupBelow).toEqual([
      { pos: 30, oldId: 'pi_aaa', newId: 'pi_000000000001', copyOf: 'pi_aaa' },
    ]);

    // Alt-drag copy above original: original shifted from pos 10 -> 40, copy inserted at 5.
    const dupAbove = findDuplicateItems(
      [{ pos: 10, itemId: 'pi_aaa' }],
      [
        { pos: 5, itemId: 'pi_aaa' },
        { pos: 40, itemId: 'pi_aaa' },
      ],
      (pos) => ({ pos: pos + 30, deleted: false }),
      makeId,
    );
    expect(dupAbove).toEqual([
      { pos: 5, oldId: 'pi_aaa', newId: 'pi_000000000002', copyOf: 'pi_aaa' },
    ]);

    // Normal drag move or cut/paste inside one doc keeps the same ID (only one occurrence).
    const moved = findDuplicateItems(
      [{ pos: 10, itemId: 'pi_aaa' }],
      [{ pos: 50, itemId: 'pi_aaa' }],
      () => ({ pos: 50, deleted: true }),
      makeId,
    );
    expect(moved).toEqual([]);
  });
});

describe('decideItemSync', () => {
  const item: PluginItem = {
    id: 'pi_111111111111',
    pluginId: 'whiteboards',
    kind: 'board',
    projectId: 'p1',
    title: 'Sketch',
    inNote: true,
    notePageId: 'np_1',
    signs: [],
    imageDrawingId: null,
    imageStale: false,
    dataVersion: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    learnerUpdatedAt: null,
    tutorChange: null,
    madeInThreadId: null,
  };
  const base = {
    itemId: item.id,
    copyOf: null,
    notePageId: 'np_1',
    item,
    isListReady: true,
  };

  it('asks the server for nothing when a note opens with its own item', () => {
    expect(decideItemSync(base)).toEqual({ do: 'nothing' });
    // Not saved yet: whose it is cannot be said.
    expect(decideItemSync({ ...base, notePageId: null })).toEqual({ do: 'nothing' });
  });

  it('makes a copy for a block that was pasted or dragged as one', () => {
    expect(decideItemSync({ ...base, item: null, copyOf: 'pi_origin' })).toEqual({
      do: 'create',
      id: item.id,
      copyOf: 'pi_origin',
    });
  });

  it('claims an item of another note, or of the sidebar', () => {
    const claim = { do: 'claim', id: item.id };
    expect(decideItemSync({ ...base, item: { ...item, notePageId: 'np_other' } })).toEqual(claim);
    expect(decideItemSync({ ...base, item: { ...item, inNote: false, notePageId: null } })).toEqual(
      claim,
    );
  });

  it('makes an item that is not there, once the list says so', () => {
    expect(decideItemSync({ ...base, item: null })).toEqual({ do: 'create', id: item.id });
    expect(decideItemSync({ ...base, item: null, isListReady: false })).toEqual({ do: 'nothing' });
  });

  it('names a block without an id first, so that it is made only once', () => {
    expect(decideItemSync({ ...base, itemId: null, item: null })).toEqual({ do: 'name' });
  });
});

describe('inTurn', () => {
  it('does one thing at a time for each item', async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((r) => {
      markFirstStarted = r;
    });
    const first = inTurn('pi_sync', async () => {
      order.push('start-1');
      markFirstStarted();
      await new Promise<void>((r) => {
        releaseFirst = r;
      });
      order.push('end-1');
      return 1;
    });
    const second = inTurn('pi_sync', async () => {
      order.push('start-2');
      return 2;
    });

    await firstStarted;
    expect(order).toEqual(['start-1']);
    releaseFirst();
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(order).toEqual(['start-1', 'end-1', 'start-2']);
  });
});
