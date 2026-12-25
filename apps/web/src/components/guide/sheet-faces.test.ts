import { describe, expect, it } from 'vite-plus/test';
import { begunItem, planPart } from '../../testing/plan-items.ts';
import { frontOf, keyOf, sheetOfStep, sheetsOf } from './sheet-faces.ts';

const pages = (from: number, to = from) => ({ resourceId: 'book', from, to });
const NAMED = { id: 'i', kind: 'practice', title: 'Numbers' };
const item = (more: object) => planPart({ ...NAMED, ...more });

const NUMBERS = [
  { kind: 'read', text: 'Read', pages: pages(7, 8) },
  { kind: 'note', text: 'Write' },
  { kind: 'note', text: 'Correct', pages: pages(7) },
  { kind: 'talk', text: 'Say it' },
];

describe('the sheets of a part', () => {
  it('has each thing it is done with once, in order', () => {
    expect(sheetsOf(item({ steps: NUMBERS })).map(keyOf)).toEqual(['page book 7', 'note', 'talk']);
  });

  it('shows the pages of a reading themselves', () => {
    const reading = item({ kind: 'read', pages: pages(9, 40) });
    expect(sheetsOf(reading).map(keyOf)).toEqual(['page book 9', 'page book 10', 'page book 11']);
    expect(sheetsOf(item({ kind: 'read' }))).toEqual([]);
  });

  it('has the step they are at on top, and what they made once it is done', () => {
    const front = (more: object = {}) => {
      const { part, place } = begunItem({ ...NAMED, steps: NUMBERS, ...more });
      return frontOf(part, place);
    };
    expect(front()).toBe('page book 7');
    expect(front({ work: { at: 3 } })).toBe('talk');
    expect(front({ work: { at: 3 }, doneOn: '2026-12-23' })).toBe('note');
    expect(sheetOfStep(item({ steps: NUMBERS }), 2)).toBe('note');
  });
});
