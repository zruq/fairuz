/** Letters of a script that is not read. One that stands in no script can be any other's. */
export const FOREIGN_LETTER = /(?![\p{Script=Latin}\p{Script=Arabic}\p{Script=Common}])\p{L}/u;

/**
 * The letters that the models can write (their `lstm-unicharset`), without accents and vowel marks,
 * and those that search takes for one of them. Any other is read as one that looks like it, with
 * great certainty: Kurdish `ە` as `ه`, and so nearly every word of Kurdish or Uyghur is another.
 */
const KNOWN_LETTERS = new Set(
  'abcdefghijklmnopqrstuvwxyzæœøłđı' + 'ءابةتثجحخدذرزسشصضطظعغفقكلمنهوىيٱیک',
);

/** Whether a word with this character in it can be read right. */
export const canBeRead = (char: string): boolean =>
  Array.from(char.normalize('NFKD').toLowerCase()).every(
    (part) => !/\p{L}/u.test(part) || KNOWN_LETTERS.has(part),
  );
