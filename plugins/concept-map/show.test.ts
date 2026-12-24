import { describe, expect, it } from 'vite-plus/test';
import { type ConceptMap, pairOf } from './map';
import { changeSight } from './show';
import { ALL, comesIn, inSight, type Sight } from './sight';

const names = ['Operator', 'Eigenvalue', 'Eigenvector', 'Basis'];
const link = (from: string, to: string) => ({ from, to, says: 'has to do with' });
const MAP: ConceptMap = {
  ideas: names.map((name) => ({ id: name.toLowerCase(), name, gist: 'It.', places: [] })),
  links: [
    link('operator', 'eigenvalue'),
    link('eigenvalue', 'eigenvector'),
    link('eigenvector', 'basis'),
  ],
};
const pair = (from: string, to: string) => pairOf({ from, to });

type Sent = Parameters<typeof changeSight>[2];
const change = (before: Sight, sent: Partial<Sent>, map = MAP) =>
  changeSight(map, before, { only: [], add: [], cover: [], ...sent });
const seen = (sight: Sight, map = MAP) => inSight(map, sight).ideas.map(({ name }) => name);

describe('going through a map', () => {
  it('begins with one idea, and has one more come in with its links', () => {
    const first = change(ALL, { only: ['eigenvalue'] });
    expect(seen(first)).toEqual(['Eigenvalue']);
    expect(inSight(MAP, first).links).toEqual([]);
    expect([...first.latest]).toEqual(['eigenvalue']);

    const second = change(first, { add: ['Eigenvector'] });
    expect(seen(second)).toEqual(['Eigenvalue', 'Eigenvector']);
    expect([...second.latest]).toEqual(['eigenvector']);
    expect([...comesIn(MAP, first, second)]).toEqual([
      'eigenvector',
      pair('eigenvalue', 'eigenvector'),
    ]);
  });

  it('ends with the whole map, which stays whole when something is put on it', () => {
    const nearly = change(ALL, { only: ['Operator', 'Eigenvalue', 'Eigenvector'] });
    const last = change(nearly, { add: ['Basis'] });
    expect(last.ideas).toBeNull();
    expect([...last.latest]).toEqual(['basis']);
    expect(inSight(MAP, last)).toBe(MAP);
    // Going on ends it, and until then it is still being talked about.
    expect(last.isLed).toBe(true);
    expect(change(last, { all: true })).toMatchObject({ ideas: null, isLed: false });
  });

  it('lets nothing stand out in a part that is shown at once', () => {
    const part = change(ALL, { only: ['Eigenvector', 'Basis'] });
    expect(seen(part)).toEqual(['Eigenvector', 'Basis']);
    expect(part.latest.size).toBe(0);
    expect(part.isLed).toBe(false);
    // Going on from there is.
    expect(change(part, { add: ['Eigenvalue'] }).isLed).toBe(true);
  });

  it('goes on from what they have seen when that comes with the next one', () => {
    const back = change(ALL, { only: ['Operator', 'Eigenvalue'], add: ['Eigenvector'] });
    expect([back.isLed, ...back.latest]).toEqual([true, 'eigenvector']);
  });

  it('goes on when all that is to be there is sent with each step', () => {
    const first = change(ALL, { only: ['Eigenvalue'] });
    const second = change(first, { only: ['Eigenvalue', 'Eigenvector'] });
    expect([...second.latest]).toEqual(['eigenvector']);
    expect(second.isLed).toBe(true);
    const all = change(second, { only: names });
    expect(change(all, { only: names })).toMatchObject({ isLed: true, latest: all.latest });
    // Another part is none.
    const other = change(second, { only: ['Operator', 'Basis'] });
    expect([other.isLed, other.latest.size]).toEqual([false, 0]);
  });

  it('covers the words of a link until the next call, and brings both of its ends', () => {
    const first = change(ALL, { only: ['Eigenvalue'] });
    const asked = change(first, { cover: [{ from: 'Eigenvector', to: 'Eigenvalue' }] });
    expect(seen(asked)).toEqual(['Eigenvalue', 'Eigenvector']);
    expect([...asked.covered]).toEqual([pair('eigenvalue', 'eigenvector')]);
    expect([...asked.latest]).toEqual(['eigenvector']);
    const answered = change(asked, {});
    expect(answered.covered.size).toBe(0);
    expect([...answered.uncovered]).toEqual([pair('eigenvalue', 'eigenvector')]);
    expect(change(answered, { add: ['Basis'] }).uncovered.size).toBe(0);
    expect(seen(answered)).toEqual(['Eigenvalue', 'Eigenvector']);
    // Also while all of the map is there.
    const whole = change(ALL, { cover: [{ from: 'Eigenvalue', to: 'Eigenvector' }] });
    expect(whole.ideas).toBeNull();
    expect(whole.covered.size).toBe(1);
    const back = change(first, { all: true, cover: [{ from: 'Eigenvalue', to: 'Eigenvector' }] });
    expect([back.ideas, back.covered.size]).toEqual([null, 1]);
  });

  it('adds nothing where nothing is hidden', () => {
    expect(change(ALL, { add: ['Basis'] })).toEqual({ ...ALL, turn: expect.any(Number) });
  });

  it('says which name it does not know, and which link is not there', () => {
    expect(() => change(ALL, { only: ['Eigenvalues'] })).toThrow(/may be "Eigenvalue"/);
    const cover = [{ from: 'Operator', to: 'Basis' }];
    expect(() => change(ALL, { cover })).toThrow(/no link between "Operator" and "Basis"/);
  });

  it('shows all of it when what was in sight is gone', () => {
    const first = change(ALL, { only: ['Basis'] });
    const without = { ideas: MAP.ideas.slice(0, 3), links: MAP.links.slice(0, 2) };
    expect(inSight(without, first)).toBe(without);
    // What was hidden with it stays in sight when the next one is named.
    expect(change(first, { add: ['Operator'] }, without).ideas).toBeNull();
  });
});
