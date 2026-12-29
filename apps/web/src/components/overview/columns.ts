import type { ThingSection } from './things.ts';

export type CardId = ThingSection | 'files';

/** How many lines a card has at most, and how high each is. Near enough to tell which side is longer. */
const LINES: Record<CardId, { most: number; height: number; more: number }> = {
  files: { most: 3, height: 116, more: 0 },
  highlights: { most: 3, height: 78, more: 0 },
  chats: { most: 5, height: 54, more: 0 },
  aids: { most: 4, height: 66, more: 0 },
  notes: { most: 1, height: 190, more: 0 },
  // With the button under them.
  mistakes: { most: 4, height: 32, more: 46 },
};
/** What each has around its lines, and the gap after it. */
const AROUND = 82;

/**
 * The cards on two sides, a wide one and a narrow one, that end as near to each other as they can
 * without another order: each goes to where there is more room. The files, when there are few, begin the
 * narrow side.
 */
export function inColumns(cards: readonly { id: CardId; count: number }[]): {
  wide: CardId[];
  narrow: CardId[];
} {
  const wide = { ids: [] as CardId[], height: 0 };
  const narrow = { ids: [] as CardId[], height: 0 };
  for (const { id, count } of cards) {
    const { most, height, more } = LINES[id];
    const side = id === 'files' || narrow.height < wide.height ? narrow : wide;
    side.ids.push(id);
    side.height += AROUND + Math.min(count, most) * height + more;
  }
  return { wide: wide.ids, narrow: narrow.ids };
}
