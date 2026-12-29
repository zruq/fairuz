import { expect, it } from 'vite-plus/test';
import { inColumns } from './columns.ts';

it('puts the files on the narrow side, and the first of the others beside them', () => {
  const cards = [
    { id: 'files', count: 2 },
    { id: 'chats', count: 1 },
  ] as const;
  expect(inColumns(cards)).toEqual({ wide: ['chats'], narrow: ['files'] });
});

it('goes on where there is more room', () => {
  const cards = [
    { id: 'files', count: 2 },
    { id: 'highlights', count: 2 },
    { id: 'chats', count: 1 },
    { id: 'notes', count: 1 },
    { id: 'mistakes', count: 1 },
  ] as const;
  expect(inColumns(cards)).toEqual({
    wide: ['highlights', 'chats', 'mistakes'],
    narrow: ['files', 'notes'],
  });
});

it('has something on both sides without files too', () => {
  const cards = [
    { id: 'highlights', count: 9 },
    { id: 'chats', count: 9 },
    { id: 'aids', count: 1 },
  ] as const;
  expect(inColumns(cards)).toEqual({ wide: ['highlights', 'aids'], narrow: ['chats'] });
});
