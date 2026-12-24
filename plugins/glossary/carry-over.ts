import {
  type Glossary,
  relinkTerms,
  type Term,
  termFinder,
  termsIn,
  withLinks,
  withTexts,
} from './term';

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Finder = ReturnType<typeof termFinder<Term>>;

/** A version of a glossary: its terms, and as they are compared. */
function versionOf(terms: Term[], findInAny: Finder, isThere: (id: string) => boolean) {
  const find = termFinder(terms);
  // A term that gets another name has the links to it rewritten in other terms. Nobody wrote in
  // those, so links are compared by which term they lead to. When they took that one out, all links
  // to it are alike: it can have had a name by then that no version knows.
  const byId = withLinks((name) => {
    const { id } = find(name) ?? findInAny(name) ?? {};
    return id && isThere(id) ? id : '';
  });
  return {
    terms,
    term: new Map(terms.map((term) => [term.id, term])),
    compared: new Map(terms.map((term) => [term.id, withTexts(term, byId)])),
  };
}

/**
 * Brings what the learner did in a glossary from one version to another. They change terms or take
 * them out, so it goes term by term, and in a term by what is said of it.
 */
export function carryOver(now: Glossary, from: Glossary | null, to: Glossary | null): Glossary {
  const all = [termsIn(to), termsIn(from), termsIn(now)] as const;
  // By any name that a term had in one of them.
  const named = all.flat();
  const findInAny = termFinder(named);
  const ids = new Set(all[2].map(({ id }) => id));
  const [after, before, mine] = all.map((terms) =>
    versionOf(terms, findInAny, (id) => ids.has(id)),
  ) as [ReturnType<typeof versionOf>, ReturnType<typeof versionOf>, ReturnType<typeof versionOf>];
  const isTheirs = (id: string, field: keyof Term) =>
    !isSame(mine.term.get(id)?.[field], before.term.get(id)?.[field]) &&
    !isSame(mine.compared.get(id)?.[field], before.compared.get(id)?.[field]);

  const carried = (is: Term, term: Term): Term => {
    const fields = Object.keys({ ...before.term.get(is.id), ...is, ...term }) as (keyof Term)[];
    const values = fields.map((field) => {
      // How a formula is typed goes with that formula.
      const goesBy = field === 'plain' ? 'term' : field;
      return [field, isTheirs(is.id, goesBy) ? is[field] : term[field]];
    });
    return Object.fromEntries(values.filter(([, value]) => value !== undefined)) as unknown as Term;
  };
  const terms = after.terms.flatMap((term) => {
    const is = mine.term.get(term.id);
    if (!before.term.has(term.id)) return [is ?? term];
    // They took it out.
    return is ? [carried(is, term)] : [];
  });
  const kept = mine.terms.filter((term) => {
    if (after.term.has(term.id)) return false;
    // It goes with the version it was in, unless they wrote in it.
    const fields = Object.keys({ ...before.term.get(term.id), ...term }) as (keyof Term)[];
    return fields.some((field) => isTheirs(term.id, field));
  });
  return { terms: relinkTerms(named, [...terms, ...kept]) };
}
