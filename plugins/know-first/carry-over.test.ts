import { describe, expect, it } from 'vite-plus/test';
import { carriedOver, writtenAgain } from './carry-over';
import { type List, ListSchema, withAsked, withKnown, withReading } from './list';

const listOf = (parts: object[]): List =>
  ListSchema.parse({ book: { title: 'The Prince' }, parts });
/** Every file is there, but for one that was deleted. */
const isGone = (id: string) => id === 'res_gone';
const again = (before: List | null, next: List) => writtenAgain(before, next, isGone);
/** As the tutor saves it for the first time. */
const made = (parts: object[]) => again(null, listOf(parts));
const known = ({ parts }: List) => parts.map(({ needs }) => needs.map((need) => need.known));

const LAW = { name: 'Roman law', uses: 'What a citizen may do' };
const WAR = { name: 'Warfare', uses: 'How armies were paid' };
const STATES = { title: 'Kinds of States', needs: [LAW] };
const SOLDIERS = { title: 'Soldiers', needs: [LAW, WAR] };

describe('a list that the tutor writes again', () => {
  it('keeps what they know, the files they added and what they were asked', () => {
    const law = { ...LAW, readings: [{ title: 'Institutes' }, { title: 'Digest' }] };
    const before = withAsked(
      withReading(
        withKnown(made([{ title: 'Soldiers', needs: [law] }]), 'roman-law', true),
        { title: 'Institutes' },
        'res_1',
      ),
      ['roman-law'],
    );
    const next = listOf([{ title: 'Soldiers', needs: [{ ...law, uses: 'Less' }, WAR] }]);
    const { parts, remembered } = again(before, next);
    expect(parts[0]!.needs.map((need) => [need.uses, need.known])).toEqual([
      ['Less', true],
      ['How armies were paid', false],
    ]);
    expect(parts[0]!.needs[0]!.readings.map(({ resourceId }) => resourceId)).toEqual([
      'res_1',
      undefined,
    ]);
    expect(remembered).toEqual(['roman-law']);
  });

  it('has a book as added only by a file that is there, theirs before one the tutor names', () => {
    const book = (resourceId?: string) => ({
      title: 'Institutes',
      ...(resourceId && { resourceId }),
    });
    const listWith = (resourceId?: string) =>
      listOf([{ title: 'Soldiers', needs: [{ ...LAW, readings: [book(resourceId)] }] }]);
    const file = (before: string | undefined, sent: string | undefined) =>
      again(listWith(before), listWith(sent)).parts[0]!.needs[0]!.readings[0]!.resourceId;
    expect(file('res_1', 'res_2')).toBe('res_1');
    expect(file('res_gone', 'res_2')).toBe('res_2');
    expect(file('res_gone', undefined)).toBeUndefined();
    expect(file(undefined, 'res_gone')).toBeUndefined();
  });

  it('tells the same subject before two chapters apart, also when ids are left out', () => {
    const parts = [STATES, { title: 'Soldiers', needs: [LAW] }];
    const first = made(parts);
    const before = withKnown(first, first.parts[1]!.needs[0]!.id, true);
    expect(known(again(before, listOf(parts)))).toEqual([[false], [true]]);
    expect(known(again(before, listOf(parts.slice(1))))).toEqual([[true]]);
  });

  it('offers to remember only what they tick, not what the tutor was told', () => {
    const first = made([{ title: 'Soldiers', needs: [{ ...LAW, known: true }, WAR] }]);
    expect(first.remembered).toEqual(['roman-law']);
    const ticked = withKnown(first, 'warfare', true);
    const next = listOf([{ title: 'Soldiers', needs: [LAW, { ...WAR, known: true }] }]);
    expect(again(ticked, next).remembered).toEqual(['roman-law']);
  });

  it('does not overrule them with what the tutor was told before', () => {
    const parts = [{ title: 'Soldiers', needs: [{ ...LAW, known: true }] }];
    const before = withKnown(made(parts), 'roman-law', false);
    expect(known(again(before, listOf(parts)))).toEqual([[false]]);
  });
});

describe('Undo of what the tutor wrote', () => {
  const older = made([SOLDIERS]);
  const newer = again(older, listOf([STATES, SOLDIERS]));

  it('keeps what they did since, and nothing else of the newer one', () => {
    const law = newer.parts[1]!.needs[0]!.id;
    const since = withAsked(withKnown(newer, law, true), [law]);
    const undone = carriedOver(since, newer, older)!;
    expect(undone.parts.map(({ title }) => title)).toEqual(['Soldiers']);
    expect(known(undone)).toEqual([[true, false]]);
    expect(undone.remembered).toEqual(['roman-law']);
    // And back: they know it, before whatever chapter it stands.
    expect(known(carriedOver(undone, older, newer)!)).toEqual([[true], [true, false]]);
  });

  it('takes back what only the tutor said that they know', () => {
    const told = again(older, listOf([{ ...SOLDIERS, needs: [{ ...LAW, known: true }, WAR] }]));
    expect(known(told)).toEqual([[true, false]]);
    expect(carriedOver(told, told, older)).toEqual(older);
  });

  it('keeps the file that they added last, and not one that only the tutor named', () => {
    const law = { ...LAW, readings: [{ title: 'Institutes' }] };
    const none = made([{ title: 'Soldiers', needs: [law] }]);
    const wrong = withReading(none, { title: 'Institutes' }, 'res_wrong');
    const right = withReading(wrong, { title: 'Institutes' }, 'res_right');
    const file = (list: List | null) => list!.parts[0]!.needs[0]!.readings[0]!.resourceId;
    // As the view hears of what it just had saved: what was on screen is older.
    expect(file(carriedOver(wrong, wrong, right))).toBe('res_right');
    // They added it since the tutor wrote.
    expect(file(carriedOver(right, none, none))).toBe('res_right');
    // It came with what the tutor wrote, and goes with that.
    expect(file(carriedOver(wrong, wrong, none))).toBeUndefined();
  });

  it('has nothing to do it to when there was no list yet', () => {
    expect(carriedOver(withKnown(older, 'warfare', true), older, null)).toBeNull();
    expect(carriedOver(null, null, older)).toEqual(older);
  });
});
