/** What the AI says of a learner's own words. */
export interface WordsReply {
  /** The numbers of what their words get right, and of what they get wrong. */
  right: number[];
  wrong: number[];
  /** What else they get wrong, which is not on the page yet. */
  added: Array<{ said: string; right: string }>;
  /** What it says to them. */
  reply: string;
}

type Label = 'right' | 'wrong' | 'also wrong' | 'holds';

/** A line that begins with a label, however it is marked: a list, a heading, in bold, with a number. */
const LABELLED =
  /^[\s>#*_`•-]*(?:\d+[.)]\s*)?[*_`]*(right|wrong|also wrong|holds)(?: instead)?(?:\s*\(?\d+\)?)?[*_`\s]*:(?:\*\*|__|[*_])?\s*(.*)$/iu;
/** A label is at the beginning, so a long line without one is not looked through. */
const labelledIn = (line: string) =>
  /right|wrong|holds/i.test(line.slice(0, 60)) ? LABELLED.exec(line) : null;
/** What the learner must never be shown: a label that was not understood, with what comes after it. */
const LEFT_OVER = /^[^\p{L}]*(?:also wrong|holds(?: instead)?\s*[(\d:])/imu;
/** Signs that only set a direction, which come with Arabic. */
const DIRECTION = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;
const NOTHING = /^(?:none|nothing|n\/a|aucune?|rien|لا شيء|لا يوجد)(?:$|[\s]*[,.;:(–—])/iu;
const PAIRS = ['**', '__', '*', '_', '`', '"', "'", '“”', '„“', '‘’', '«»'].map((pair) =>
  new Set(pair).size === 2 ? [pair[0]!, pair[1]!] : [pair, pair],
);

/** Without the quotes and marks that are around all of it. */
function bare(text: string): string {
  let value = text.trim();
  // In bold together with its label, it has only the end of that.
  if (value.endsWith('**') && value.split('**').length % 2 === 0) value = value.slice(0, -2).trim();
  for (let isDone = false; !isDone;) {
    isDone = true;
    for (const [open, close] of PAIRS as Array<[string, string]>) {
      if (!value.startsWith(open) || !value.endsWith(close)) continue;
      const inner = value.slice(open.length, -close.length);
      if (value.length <= open.length + close.length) continue;
      if (inner.includes(open) || inner.includes(close)) continue;
      value = inner.trim();
      isDone = false;
    }
  }
  return value;
}

const isNothing = (value: string) =>
  !/[\p{L}\p{N}]/u.test(value) || NOTHING.test(value.replace(/^[([]+|[)\]]+$/g, ''));

/** Null when it is not only numbers, or “none”: a note about them can have numbers of its own. */
function numbersIn(value: string): number[] | null {
  if (isNothing(bare(value))) return [];
  const list = value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/\([^)]*\)|\$[^$]*\$/g, ' ');
  if (!/^(?:[\s\d,;&+.#*_`،؛]|and|et|و|things?|points?|numbers?)*$/iu.test(list)) return null;
  return list.match(/\d+/g)?.map(Number) ?? null;
}

/**
 * Reads a reply; null when it is not clear, so that it is asked for again. Something that was found
 * wrong must neither get lost, or the words would count as right, nor be shown to the learner.
 */
export function parseWordsReply(raw: string): WordsReply | null {
  const lines = raw
    .replace(DIRECTION, '')
    .split(/\r?\n/)
    // Without empty lines, fences and rules.
    .filter((line) => /[^-*_\s]/.test(line) && !line.trimStart().startsWith('```'));
  const numbers: Partial<Record<'right' | 'wrong', number[]>> = {};
  const found: Array<{ label: 'also wrong' | 'holds'; value: string; at: number }> = [];
  const others: Array<{ line: string; at: number }> = [];
  let last = -1;
  for (let at = 0; at < lines.length; at++) {
    const labelled = labelledIn(lines[at]!);
    if (!labelled) {
      others.push({ line: lines[at]!, at });
      continue;
    }
    const label = labelled[1]!.toLowerCase() as Label;
    if (label in numbers) {
      // It thought again, or what it says to them only begins with the same word.
      if (numbersIn(labelled[2]!)) return null;
      others.push({ line: lines[at]!, at });
      continue;
    }
    let value = labelled[2]!;
    const next = lines[at + 1];
    if (!value.trim() && next && !labelledIn(next)) {
      value = next;
      at++;
    }
    last = at;
    if (label === 'right' || label === 'wrong') {
      const read = numbersIn(value);
      if (!read) return null;
      numbers[label] = read;
    } else if (!isNothing(bare(value))) {
      // Two on one line, or one that goes on below: nobody can tell where it ends.
      const other = label === 'holds' ? /\balso wrong\s*:/i : /\bholds(?: instead)?\s*:/i;
      if (other.test(value) || value.trim().endsWith(':')) return null;
      found.push({ label, value: bare(value), at });
    }
  }
  // Only what comes after all of that is for the learner. What it thinks before can have the answer
  // in it.
  const reply = others.filter(({ at }) => at > last).map(({ line }) => line);
  if (!numbers.right || !numbers.wrong || reply.length === 0) return null;
  const added: WordsReply['added'] = [];
  if (found.length % 2 === 1) return null;
  for (let i = 0; i < found.length; i += 2) {
    const pair = [found[i]!, found[i + 1]!] as const;
    const said = pair.find(({ label }) => label === 'also wrong');
    const holds = pair.find(({ label }) => label === 'holds');
    if (!said || !holds) return null;
    // What stands between the two can belong to the first.
    if (others.some(({ at }) => at > pair[0].at && at < pair[1].at)) return null;
    added.push({ said: said.value, right: holds.value });
  }
  const text = reply.join('\n').trim();
  if (LEFT_OVER.test(text)) return null;
  return { right: numbers.right, wrong: numbers.wrong, added, reply: text };
}

/** Tells whether two say the same, without what is only how they are written. */
export const sameWords = (one: string, other: string): boolean => keyOf(one) === keyOf(other);
const keyOf = (text: string) =>
  text
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}=≠<>≤≥+−-]/gu, '');
