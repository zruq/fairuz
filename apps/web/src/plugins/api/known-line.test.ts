import { REMEMBERED_LINE_MAX_CHARS } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { thatFit } from './known-line.ts';

const lineOf = (names: readonly string[]) => `I know: ${names.join(', ')}.`;
const needs = (...names: string[]) => names.map((name, i) => ({ id: `${i}`, name }));
const ids = (...names: string[]) => thatFit(needs(...names), lineOf).ids;

describe('what is offered to be remembered', () => {
  it('is all of it when that fits in one line, one that is there twice once', () => {
    const { ids: fitting, names } = thatFit(needs('Groups', 'Rings', 'Groups'), lineOf);
    expect(fitting).toHaveLength(3);
    expect(names).toEqual(['Groups', 'Rings']);
  });

  it('leaves for later what would make the line too long', () => {
    const long = (letter: string) => letter.repeat(REMEMBERED_LINE_MAX_CHARS / 2 - 10);
    const all = needs(long('a'), long('b'), long('c'), 'Rings');
    const first = thatFit(all, lineOf);
    expect(first.ids).toEqual(['0', '1', '3']);
    expect(lineOf(first.names).length).toBeLessThanOrEqual(REMEMBERED_LINE_MAX_CHARS);
    const rest = all.filter(({ id }) => !first.ids.includes(id));
    expect(thatFit(rest, lineOf).ids).toEqual(['2']);
  });

  it('is not held up by a name that no line can have', () => {
    expect(ids('Two\nlines', 'Rings')).toEqual(['1']);
    expect(ids('Two\nlines')).toEqual([]);
  });
});
