/**
 * A key as shortcuts name it. Where the keyboard writes another script, such as Arabic, it is the
 * Latin letter, or the comma, in the same place.
 */
export function letterOf({ key, code }: { key: string; code: string }): string {
  const isForeign = /^\p{L}+$/u.test(key) && !/\p{Script=Latin}/u.test(key);
  const inPlace = code === 'Comma' ? ',' : /^Key([A-Z])$/.exec(code)?.[1];
  return ((isForeign && inPlace) || key).toLowerCase();
}
