import type { MarkedText } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { entriesOf, piecesOf } from './in-sentences.ts';
import type { HighlightThing } from './things.ts';

const thing = (key: string) => ({ key }) as HighlightThing;
const SENTENCE: MarkedText = {
  text: 'It is a line and a plane.',
  highlights: [
    { id: 'a', from: 3, to: 12 },
    { id: 'b', from: 8, to: 12 },
    { id: 'c', from: 17, to: 24 },
  ],
};

it('puts those of one sentence together, where the first of them is', () => {
  const things = ['x', 'a', 'y', 'c'].map(thing);
  const entries = entriesOf(things, [SENTENCE]);
  expect(entries.map(({ things: own }) => own.map(({ key }) => key))).toEqual([
    ['x'],
    ['a', 'c'],
    ['y'],
  ]);
  expect(entries.map(({ sentence }) => sentence !== null)).toEqual([false, true, false]);
});

it('cuts a sentence at its highlights, also when one is inside another', () => {
  expect(piecesOf(SENTENCE)).toEqual([
    { words: 'It ', id: null },
    { words: 'is a line', id: 'a' },
    { words: ' and ', id: null },
    { words: 'a plane', id: 'c' },
    { words: '.', id: null },
  ]);
});
