import type { List } from './list';

const RTL_LETTERS = /[\u0590-\u08ff\ufb1d-\ufefc]/g;

/**
 * The way the tutor's words run. The book can be in another language than they are, and the
 * interface in a third, and yet all lines begin on one side.
 */
export function directionOf({ parts }: Pick<List, 'parts'>): 'rtl' | 'ltr' {
  const words = parts
    .flatMap(({ remark, needs, notes }) => [
      remark,
      ...needs.flatMap(({ name, uses, told, dates }) => [
        told,
        uses,
        name,
        ...(dates ?? []).map(({ what }) => what),
      ]),
      ...notes.map(({ name }) => name),
    ])
    .join(' ');
  const count = (letters: RegExp) => words.match(letters)?.length ?? 0;
  return count(RTL_LETTERS) * 2 > count(/\p{L}/gu) ? 'rtl' : 'ltr';
}
