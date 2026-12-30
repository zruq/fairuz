import { expect, it } from 'vite-plus/test';
import { FoldedText, foldQuery } from './find-text.ts';

/** What was found, as it is in the text, and without its spaces. */
function found(text: string, query: string) {
  const folded = new FoldedText(text);
  const letters = text.replace(/\s/gu, '');
  return [...folded.find(foldQuery(query))].map(({ start, end }) => {
    const [inText, inLetters] = [folded.starts, folded.places].map(
      (of) => [of[start.word]! + start.at, of[end.word]! + end.at] as const,
    ) as [readonly [number, number], readonly [number, number]];
    return [text.slice(...inText), letters.slice(...inLetters)];
  });
}

it('compares a text as it compares what is looked for, for every kind of word', () => {
  // Plain words take a short way of their own, which must give the same.
  const signs = Array.from({ length: 0x7f - 0x21 }, (_, i) => String.fromCharCode(0x21 + i));
  const words = ['a', 'B', '7', 'é', 'ﬁ', 'كِتَاب', '学', '\u00ad', ...signs];
  for (const one of words) {
    for (const other of words) {
      const text = `${one}${other} ${other}\u00a0${one} Ab-${one}\n${other}-c x${one}y`;
      const [inText, inLetters] = found(text, text)[0] ?? [];
      // Nothing is left out but what doesn't count, such as a soft hyphen at an end.
      expect([text, foldQuery(inText ?? '')]).toEqual([text, foldQuery(text)]);
      expect(inLetters).toBe(inText?.replace(/\s/gu, ''));
    }
  }
});

it('tells where in a text it found something, across words and inside them', () => {
  expect(found('The  Knight,\nsaid Sancho', 'knight said')).toEqual([]);
  expect(found('The  Knight,\nsaid Sancho', 'the KNIGHT, s')).toEqual([
    ['The  Knight,\ns', 'TheKnight,s'],
  ]);
  expect(found('one Théo-rème two', 'theoreme')).toEqual([['Théo-rème', 'Théo-rème']]);
  expect(found('in-put Input', 'input')).toEqual([
    ['in-put', 'in-put'],
    ['Input', 'Input'],
  ]);
});
