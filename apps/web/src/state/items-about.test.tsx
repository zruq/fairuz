// @vitest-environment jsdom
import type { PluginItemSign, Resource, Spot } from '@fairuz/contracts';
import { expect, it, vi } from 'vite-plus/test';
import { deckItem, settle, setUpWindow, show } from '../plugins/testing/window.tsx';
import { useItemsOnPages } from './items-about.ts';

setUpWindow();

const BOOK = { id: 'book', sha256: 'x', kind: 'pdf' } as Resource;
const SPOT: Spot = { in: 'page', bbox: { x: 0, y: 0.4, width: 1, height: 0.1 }, boxes: [] };
const sign = (pageNum: number, at: PluginItemSign['at'] = null, resourceId = 'book') => ({
  id: `${pageNum} ${JSON.stringify(at)}`,
  resourceId,
  pageNum,
  at,
});
const about = (...of: Parameters<typeof sign>) => ({ dataVersion: 1, signs: [sign(...of)] });
const PASSAGE = { firstWords: 'counted from', lastWords: 'given' };

function Signs({ first, last }: { first: number; last: number }) {
  const found = useItemsOnPages('p', BOOK, { first, last });
  return (
    <p>
      {found
        .map(({ item, page, spot }) => `${item.title} ${page} ${spot ? 'there' : 'top'}`)
        .join(', ')}
    </p>
  );
}

it('has a sign for each item about a page on screen, beside its passage or at the top', async () => {
  const findPassage = vi.fn(async (_id: string, { firstWords }: { firstWords?: string }) =>
    firstWords === 'lost words' ? [] : [SPOT],
  );
  const items = [
    deckItem({ id: 'pi_00000000000a', title: 'Passage', ...about(3, PASSAGE) }),
    deckItem({ id: 'pi_00000000000b', title: 'Page', ...about(3) }),
    deckItem({ id: 'pi_000000000011', title: 'Twin', ...about(3, PASSAGE) }),
    deckItem({ id: 'pi_00000000000c', title: 'Lost', ...about(4, { firstWords: 'lost words' }) }),
    deckItem({ id: 'pi_00000000000d', title: 'Far', ...about(40, { firstWords: 'far away' }) }),
    deckItem({ id: 'pi_00000000000e', title: 'Other', ...about(3, null, 'another') }),
    deckItem({ id: 'pi_00000000000f', title: 'Undone', ...about(3), dataVersion: null }),
    deckItem({ id: 'pi_000000000010', title: 'None', dataVersion: 1 }),
    // About two places: a picture, and a part of a page, which says itself where it is.
    deckItem({
      id: 'pi_000000000012',
      title: 'Two',
      dataVersion: 1,
      signs: [
        sign(3, { bbox: { x: 0, y: 0.5, width: 0.5, height: 0.1 } }),
        sign(4, { picture: 2 }),
        sign(40, { picture: 1 }),
      ],
    }),
  ];
  const t = await show(items, <Signs first={3} last={3} />, {}, {
    findPassage,
  } as never);
  await settle();
  await settle();
  expect(t.host.textContent).toBe(
    'Passage 3 there, Page 3 top, Twin 3 there, Lost 4 top, Two 3 there, Two 4 there',
  );
  expect(findPassage.mock.calls.map(([, mark]) => mark)).toEqual([
    { firstWords: 'counted from', lastWords: 'given', pageNum: 3 },
    { firstWords: 'lost words', pageNum: 4 },
    { picture: 2, pageNum: 4 },
  ]);
  // Words that are there several times mean the first place, as for a note with words.
  expect(findPassage.mock.calls[0]).toEqual([
    'book',
    { ...PASSAGE, pageNum: 3 },
    { takesFirst: true },
  ]);
});
