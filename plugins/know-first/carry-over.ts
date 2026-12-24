import { isSameBook, type List, type Need, type Part, type Reading } from './list';

/** What the learner did with a list goes on in another version of it. */

/**
 * The subject that one was in an earlier version. The same subject can stand before two chapters,
 * and models leave ids out: the chapter counts most, then the id, and the name alone only when there
 * is one of it.
 */
function whatItWas(before: readonly Part[], part: Part, need: Need): Need | undefined {
  const named = before.flatMap(({ title, needs }) =>
    needs.filter(({ name }) => name === need.name).map((old) => ({ old, title })),
  );
  const [only] = named.length === 1 ? named : [];
  return (
    named.find(({ title }) => title === part.title)?.old ??
    before.flatMap(({ needs }) => needs).find(({ id }) => id === need.id && named.length !== 1) ??
    only?.old
  );
}

/** `list` with each of its subjects changed, and those that they were asked about. */
function withNeeds(
  list: List,
  change: (need: Need, part: Part) => { need: Need; wasAsked: boolean },
): List {
  const remembered: string[] = [];
  const parts = list.parts.map((part) => ({
    ...part,
    needs: part.needs.map((one) => {
      const { need, wasAsked } = change(one, part);
      if (wasAsked) remembered.push(need.id);
      return need;
    }),
  }));
  return { ...list, parts, remembered };
}

/** The file that a book was added as, where a subject recommends it. */
const fileIn = (need: Need | undefined, book: Reading): string | undefined =>
  need?.readings.find((one) => isSameBook(one, book))?.resourceId;

/**
 * As the tutor wrote it, in the place of `before`. What it says that they know, it has from them, so
 * nobody asks whether to remember that. A file that `isGone` is no reason to call a book added.
 */
export const writtenAgain = (
  before: List | null,
  next: List,
  isGone: (resourceId: string) => boolean,
): List =>
  withNeeds(next, (need, part) => {
    const old = before ? whatItWas(before.parts, part, need) : undefined;
    const wasAsked = old !== undefined && before!.remembered.includes(old.id);
    // They can have said that they do not know it after all.
    const known = old?.known || (need.known && !wasAsked);
    const readings = need.readings.map((book) => ({
      ...book,
      resourceId: [fileIn(old, book), book.resourceId].find((id) => id && !isGone(id)),
    }));
    return {
      need: { ...need, known, readings },
      wasAsked: wasAsked || (known && !old?.known),
    };
  });

/**
 * For Undo of what the tutor wrote: they made `now` of `from`, and the same is done to `to`. Null
 * when there is no list to do it to.
 */
export function carriedOver(now: List | null, from: List | null, to: List | null): List | null {
  if (!to || !now) return to;
  return withNeeds(to, (need, part) => {
    const is = whatItWas(now.parts, part, need);
    const was = from ? whatItWas(from.parts, part, need) : undefined;
    const isTheirs = is && was && is.known !== was.known;
    const wereAsked = (list: List | null, one: Need | undefined) =>
      one !== undefined && (list?.remembered.includes(one.id) ?? false);
    const readings = need.readings.map((book) => {
      const file = fileIn(is, book);
      return is && was && file !== fileIn(was, book) ? { ...book, resourceId: file } : book;
    });
    return {
      need: { ...need, known: isTheirs ? is.known : need.known, readings },
      wasAsked: wereAsked(to, need) || (wereAsked(now, is) && !wereAsked(from, was)),
    };
  });
}
