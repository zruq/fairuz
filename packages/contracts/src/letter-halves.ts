const FIRST_HALF = /^[\ud800-\udbff]$/;
const SECOND_HALF = /^[\udc00-\udfff]$/;

/**
 * PDFium hands over a letter outside the first 65,536 of Unicode, such as the 𝑢 of a formula, as
 * the two halves UTF-16 makes of it. Neither half is a letter, so nothing finds the word they are in.
 */
export function joinHalves<T extends { text: string }>(chars: readonly T[]): T[] {
  const joined: T[] = [];
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i]!;
    const next = chars[i + 1];
    if (next && FIRST_HALF.test(char.text) && SECOND_HALF.test(next.text)) {
      joined.push({ ...char, text: char.text + next.text });
      i += 1;
    } else {
      joined.push(char);
    }
  }
  return joined;
}
