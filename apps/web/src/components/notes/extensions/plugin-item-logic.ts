/**
 * How the block for an item of a plugin behaves in a note, whatever the item is. Free of
 * React, so that it is quick to test.
 */

/**
 * Heights while it is edited in place. The lowest is what Excalidraw needs: below 500 px it turns to
 * its layout for phones, and at a fractional zoom it can measure a little less than it is given.
 */
export const DEFAULT_ITEM_HEIGHT = 520;
export const MIN_ITEM_HEIGHT = 520;
export const MAX_ITEM_HEIGHT = 900;
/** Left for the app's header and the margin below, so that the handle stays in reach. */
export const VIEWPORT_RESERVE = 128;

/** How far it grows past the text column while it is edited, and the gap kept to the pane's edges. */
export const BREAKOUT_MAX_WIDTH = 1040;
export const BREAKOUT_GUTTER = 24;

/**
 * The note's text column (~38rem) is narrower than what most items need, so the block breaks out of
 * it, centred, while it is edited. Never narrower than the column itself.
 */
export function breakoutWidth(columnWidth: number, paneWidth: number): number {
  const room = Math.min(paneWidth - 2 * BREAKOUT_GUTTER, BREAKOUT_MAX_WIDTH);
  return Math.round(Math.max(columnWidth, room));
}

/** Whether its view has the room it needs beside the text, or has to cover the window. */
export function fitsInNote(viewWidth: number, minWidth: number): boolean {
  return Number.isFinite(viewWidth) && viewWidth > 0 && viewWidth >= minWidth;
}

/** The highest it can be dragged in a window of this height. */
export function maxItemHeight(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return MAX_ITEM_HEIGHT;
  return Math.min(
    MAX_ITEM_HEIGHT,
    Math.max(MIN_ITEM_HEIGHT, Math.floor(viewportHeight - VIEWPORT_RESERVE)),
  );
}

/** Reads a stored or dragged height, within what is allowed. */
export function clampItemHeight(value: unknown, maxHeight: number = MAX_ITEM_HEIGHT): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(num)) return DEFAULT_ITEM_HEIGHT;
  const cap = Math.max(MIN_ITEM_HEIGHT, Math.min(MAX_ITEM_HEIGHT, Math.round(maxHeight)));
  return Math.min(cap, Math.max(MIN_ITEM_HEIGHT, Math.round(num)));
}

export interface TargetLike {
  closest?: (selector: string) => unknown;
  parentElement?: { closest: (selector: string) => unknown } | null;
}

/** A text node has no `closest` of its own. */
function closest(target: TargetLike, selector: string): boolean {
  return Boolean(target.closest?.(selector) ?? target.parentElement?.closest(selector));
}

/** Everything the app shows is in one child of `body`, and what lies over it is in others. */
function layerOf(node: Node): Node {
  let layer = node;
  while (layer.parentNode && layer.parentNode !== node.ownerDocument?.body) {
    layer = layer.parentNode;
  }
  return layer;
}

/**
 * Whether something pressed ends the editing of a block. The chat does not: the tutor is told what
 * is on screen in the item, and changes it while the learner watches. Nor does what lies over the
 * window, such as a menu of the view or of the chat.
 */
export function endsEditing(target: Node, block: Node | null): boolean {
  if (!block) return true;
  if (block.contains(target) || closest(target, '[data-chat]')) return false;
  return layerOf(target) === layerOf(block);
}

/** Whether the note leaves an event alone: all of them while editing, and those in the caption. */
export function isForItem(target: TargetLike | null): boolean {
  if (!target) return false;
  return closest(target, '[data-item-editing="true"]') || closest(target, '[data-item-caption]');
}

export interface OpenItemBlock {
  id: string;
  /** Saves it and closes it, or removes it when there is nothing in it. */
  finish: () => Promise<void>;
}

/** Keeps at most one item open at a time in each note editor. */
export function createOpenItems() {
  const openIn = new WeakMap<object, OpenItemBlock>();
  return {
    open(editor: object, block: OpenItemBlock): void {
      const previous = openIn.get(editor);
      openIn.set(editor, block);
      if (previous && previous.id !== block.id) void previous.finish();
    },
    close(editor: object, id: string): void {
      if (openIn.get(editor)?.id === id) openIn.delete(editor);
    },
    openId: (editor: object): string | null => openIn.get(editor)?.id ?? null,
  };
}

export const openItems = createOpenItems();

/** The window chooses the id of an item in a note, see `PluginItemClientIdSchema`. */
export const newItemId = () => `pi_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;

export interface ItemInDoc {
  pos: number;
  itemId: string;
}

export interface MappedPos {
  pos: number;
  deleted: boolean;
}

export interface NewItemId {
  pos: number;
  oldId: string;
  newId: string;
  copyOf: string;
}

/**
 * Finds the items that are in a note more than once, after a copy was pasted or dragged. The one
 * that was there before keeps its id (`mapPos` says where it is now); each other one gets an id of
 * its own and starts as a copy.
 */
export function findDuplicateItems(
  oldEntries: readonly ItemInDoc[],
  newEntries: readonly ItemInDoc[],
  mapPos: (pos: number) => MappedPos,
  makeId: () => string = newItemId,
): NewItemId[] {
  const byId = new Map<string, ItemInDoc[]>();
  for (const entry of newEntries) {
    if (!entry.itemId) continue;
    const list = byId.get(entry.itemId);
    if (list) list.push(entry);
    else byId.set(entry.itemId, [entry]);
  }

  // Only compute mapped positions if at least one id is duplicated.
  let hasDup = false;
  for (const list of byId.values()) {
    if (list.length > 1) {
      hasDup = true;
      break;
    }
  }
  if (!hasDup) return [];

  const survivingPositionsById = new Map<string, Set<number>>();
  for (const old of oldEntries) {
    if (!old.itemId) continue;
    const list = byId.get(old.itemId);
    if (!list || list.length <= 1) continue;
    const mapped = mapPos(old.pos);
    if (mapped.deleted) continue;
    const set = survivingPositionsById.get(old.itemId) ?? new Set<number>();
    set.add(mapped.pos);
    survivingPositionsById.set(old.itemId, set);
  }

  const reassignments: NewItemId[] = [];
  for (const [id, entries] of byId) {
    if (entries.length <= 1) continue;
    const surviving = survivingPositionsById.get(id);
    let originalIdx = surviving ? entries.findIndex((e) => surviving.has(e.pos)) : -1;
    if (originalIdx === -1) originalIdx = 0;
    for (let i = 0; i < entries.length; i++) {
      if (i === originalIdx) continue;
      const entry = entries[i]!;
      reassignments.push({
        pos: entry.pos,
        oldId: id,
        newId: makeId(),
        copyOf: id,
      });
    }
  }
  return reassignments;
}
