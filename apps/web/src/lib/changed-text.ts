export interface TextPart {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

/** With fewer words in common than this, two versions are easier to read one after the other. */
const LEAST_IN_COMMON = 0.5;

/** What stays of `from` in `to`, in order, with what went and came between. */
function compare(from: readonly string[], to: readonly string[]): TextPart[] {
  // The most that the rest of both have in common, from each place in them on.
  const common = Array.from({ length: from.length + 1 }, () => new Uint16Array(to.length + 1));
  for (let i = from.length - 1; i >= 0; i--) {
    for (let j = to.length - 1; j >= 0; j--) {
      common[i]![j] =
        from[i] === to[j]
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const parts: TextPart[] = [];
  const add = (kind: TextPart['kind'], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += ` ${text}`;
    else parts.push({ kind, text });
  };
  let [i, j] = [0, 0];
  while (i < from.length || j < to.length) {
    if (i < from.length && j < to.length && from[i] === to[j]) {
      add('same', from[i]!);
      i++;
      j++;
    } else if (j === to.length || (i < from.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
      add('removed', from[i++]!);
    } else {
      add('added', to[j++]!);
    }
  }
  return parts;
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** The sentences that are not the same in two versions of a text, with the words that changed. */
export function changedText(from: string, to: string): TextPart[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const sentencesOf = (text: string) =>
    [...segmenter.segment(text)].map(({ segment }) => wordsOf(segment).join(' ')).filter(Boolean);
  const sentences = compare(sentencesOf(from), sentencesOf(to));
  return sentences.flatMap((part, i): TextPart[] => {
    if (part.kind === 'same') return [];
    const [before, after] = [sentences[i - 1], sentences[i + 1]];
    if (part.kind === 'added') return before?.kind === 'removed' ? [] : [part];
    if (after?.kind !== 'added') return [part];
    const [old, now] = [wordsOf(part.text), wordsOf(after.text)];
    const words = compare(old, now);
    const inCommon = words.flatMap(({ kind, text }) => (kind === 'same' ? wordsOf(text) : []));
    return inCommon.length / Math.max(old.length, now.length) < LEAST_IN_COMMON
      ? [part, after]
      : words;
  });
}
