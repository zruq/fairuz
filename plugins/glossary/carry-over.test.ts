// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { carryOver } from './carry-over';
import { randomFrom } from '../../apps/web/src/plugins/testing/random';
import {
  type Glossary,
  relinkTerms,
  type Term,
  termFinder,
  termTextParts,
  withoutTermLinks,
} from './term';

const term = (id: string, more: Partial<Term> = {}): Term => ({
  id,
  term: id,
  also: [],
  meaning: 'What it is.',
  example: [],
  notThis: [],
  ...more,
});
const of = (...terms: Term[]): Glossary => ({ terms });

it('takes back what the tutor changed, and leaves what the learner did', () => {
  const before = of(term('list'), term('set'), term('old'));
  const after = of(
    term('list', { meaning: 'Fairuz’s.', example: ['One.'] }),
    term('set'),
    term('ring'),
  );
  // They wrote a meaning of their own, and took out a term.
  const now = of(term('list', { meaning: 'Mine.', example: ['One.'] }), term('ring'));
  const undone = carryOver(now, after, before);
  expect(undone).toEqual(of(term('list', { meaning: 'Mine.' }), term('old')));
  expect(carryOver(undone, before, after)).toEqual(now);
});

it('knows a term by any name it had, and takes no link for something they wrote', () => {
  const before = of(term('List'));
  const ring = term('Ring', { meaning: 'Unlike a [[List]].' });
  const after = of(term('List'), ring);
  // They gave List another name, which changed the link in Ring as well.
  const list = { ...term('Sequence'), id: 'List' };
  const now = of(list, { ...ring, meaning: 'Unlike a [[Sequence|List]].' });
  expect(carryOver(now, after, before)).toEqual(of(list));
  expect(carryOver(of(list), before, after)).toEqual(now);
});

it('takes a term that they took out for no change of those that link to it', () => {
  // Its id is not its name, as with every name of two words.
  const space = { ...term('vector space'), id: 'vector-space' };
  const kernel = term('kernel', { meaning: 'Part of a [[vector space]].' });
  const before = of(space, kernel);
  const better = { ...kernel, meaning: 'What goes to 0 in a [[vector space]].' };
  const image = term('image', { meaning: 'Also a [[vector space]].' });
  const after = of(space, better, image);
  expect(carryOver(of(better, image), after, before)).toEqual(of(kernel));
  expect(carryOver(of(kernel), before, after)).toEqual(of(better, image));
});

it('knows that a term they gave another name and then took out is that one', () => {
  const space = { ...term('vector space'), id: 'vector-space' };
  const kernel = term('kernel', { meaning: 'Part of a [[vector space]].' });
  const before = of(space, kernel);
  const better = { ...kernel, meaning: 'What goes to 0 in a [[vector space]].' };
  const after = of(space, better, term('image', { meaning: 'Also a [[vector space]].' }));
  // No version has the name that the links have now.
  const now = of(
    { ...better, meaning: 'What goes to 0 in a [[linear space|vector space]].' },
    term('image', { meaning: 'Also a [[linear space|vector space]].' }),
  );
  expect(carryOver(now, after, before)).toEqual(of(kernel));
});

it('has how a formula is typed go with the name that stays', () => {
  const formula = { ...term('$F$'), id: 'f', plain: 'F' };
  const named = { ...term('Field'), id: 'f' };
  const mine = { ...named, term: 'Corps' };
  expect(carryOver(of(mine), of(named), of(formula))).toEqual(of(mine));
  expect(carryOver(of(named), of(named), of(formula))).toEqual(of(formula));
});

it('leaves no link that leads nowhere when a name of the tutor’s goes', () => {
  const set = term('Set', { meaning: 'Not a [[List]].' });
  const before = of(term('List'), set);
  const named = { ...set, meaning: 'Not a [[Sequence|List]].' };
  const after = of({ ...term('Sequence'), id: 'List' }, named);
  const mine = { ...named, example: ['Mine.'], notThis: ['No [[Sequence]].'] };
  expect(carryOver(of(after.terms[0]!, mine), after, before)).toEqual(
    of(term('List'), { ...set, example: ['Mine.'], notThis: ['No [[List|Sequence]].'] }),
  );
});

it('keeps a new term that they wrote in, and drops one that they did not', () => {
  const after = of(term('ring'), term('field'));
  const now = of(term('ring', { also: ['anneau'] }), term('field'));
  expect(carryOver(now, after, null)).toEqual(of(term('ring', { also: ['anneau'] })));
  expect(carryOver(of(), null, after)).toEqual(after);
});

/**
 * Any number of things that both did, with names of two words, so that no id is a name. What the
 * tutor writes begins with T and what the learner writes with L.
 */
it('loses nothing of theirs and leaves nothing of the tutor’s, whatever both did', () => {
  for (let seed = 1; seed <= 3_000; seed++) {
    const random = randomFrom(seed);
    let count = 0;
    const named = (name: string): Term => ({ ...term(name), id: name.replace(' ', '-') });
    const link = (terms: readonly Term[]) => `[[${terms[random(terms.length)]?.term ?? 'none'}]]`;
    const act = (terms: Term[], who: 'T' | 'L'): Term[] => {
      const at = random(terms.length);
      const is = terms[at];
      const say = `${who}${++count} of a ${link(terms)}.`;
      const what = random(who === 'T' ? 5 : 4);
      if (what === 4) return [...terms, { ...named(`${who} word${count}`), meaning: say }];
      if (!is) return terms;
      if (what === 3) return terms.length > 1 ? terms.toSpliced(at, 1) : terms;
      const changed = {
        ...is,
        ...(what === 0 && { meaning: say }),
        ...(what === 1 && { example: [...is.example, say] }),
        ...(what === 2 && { term: `${who} name${count}` }),
      };
      return relinkTerms(terms, terms.with(at, changed));
    };
    const several = (terms: Term[], who: 'T' | 'L') =>
      Array.from({ length: 1 + random(4) }).reduce<Term[]>((all) => act(all, who), terms);

    const start = ['vector space', 'linear map', 'null space'].map(named);
    const before = relinkTerms(
      start,
      start.map((one) => ({ ...one, meaning: `Of a ${link(start)}.` })),
    );
    const after = several(before, 'T');
    const now = several(after, 'L');
    const undone = carryOver({ terms: now }, { terms: after }, { terms: before }).terms;

    const byId = (terms: readonly Term[]) => new Map(terms.map((one) => [one.id, one]));
    const [was, had, theirs, is] = [before, after, now, undone].map(byId) as [
      Map<string, Term>,
      Map<string, Term>,
      Map<string, Term>,
      Map<string, Term>,
    ];
    const isWritten = (field: 'term' | 'meaning' | 'example', { [field]: said }: Term) =>
      [said].flat().some((text) => text.startsWith('L'));
    const fields = ['term', 'meaning', 'example'] as const;
    const reads = (said: string | string[] | undefined) =>
      [said ?? []].flat().map(withoutTermLinks);

    // All from before but what they took out, and of the tutor's new ones those they wrote in.
    const stay = [
      ...[...was.keys()].filter((id) => theirs.has(id) || !had.has(id)),
      ...now.filter((one) => !was.has(one.id) && fields.some((field) => isWritten(field, one))),
    ].map((one) => (typeof one === 'string' ? one : one.id));
    expect([...is.keys()].sort(), `${seed}`).toEqual(stay.sort());
    for (const [id, one] of is) {
      const mine = theirs.get(id);
      for (const field of fields) {
        const from = mine && (isWritten(field, mine) || !was.has(id)) ? mine : was.get(id)!;
        expect(reads(one[field]), `${seed} ${id} ${field}`).toEqual(reads(from[field]));
      }
    }
    // A link leads to its term, by whatever name that had.
    const [find, ...others] = [undone, before, after, now].map((terms) => termFinder(terms));
    for (const { meaning, example } of undone) {
      for (const part of [meaning, ...example].flatMap(termTextParts)) {
        if (typeof part === 'string') continue;
        const id = others.map((other) => other(part.term)?.id).find(Boolean);
        if (id && is.has(id)) expect(find!(part.term)?.id, `${seed} ${part.term}`).toBe(id);
      }
    }
  }
});
