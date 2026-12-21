import { differences } from './differences.ts';
import { LINK_RE, markdownParts } from './markdown-parts.ts';

/**
 * Brings the tutor's Markdown into the note's own way of writing it, before anybody reads it. A
 * model reads `21\. Januar` in a note and writes `21. Januar`, and means nothing by it. Read as it
 * stands that is an item of a list, which counts on from the one before: 15. Januar. `stays` are the
 * lines that would have been a list, bold or the like without that. They are for the tutor to hear of,
 * since it can have meant it.
 */
export function asTheNoteWrites(
  own: string,
  markdown: string,
): { markdown: string; stays: string[] } {
  const signed = withOwnSigns(own, withBreaks(markdown));
  return { ...signed, markdown: withNumbersAsWritten(own, signed.markdown) };
}

const BEGINS_BLOCK = /^[ \t>]*(?:(?:[-*+]|1[.)])[ \t]|#{1,6}[ \t]|`{3}|~{3}|\$\$|\||={3}|-{3}|$)/;

/** The Markdown with this done to what is neither code nor a formula. */
const inText = (markdown: string, change: (text: string) => string): string =>
  markdownParts(markdown)
    .map(({ kind, raw }) => (kind === 'text' ? change(raw) : raw))
    .join('');

/** A line break is written `\`. With two spaces, as models write it too, it can't be seen. */
function withBreaks(markdown: string): string {
  if (!/ {2}\n/.test(markdown)) return markdown;
  return inText(markdown, (text) =>
    text.replace(/^(.*\S) {2,}\n(?=(.*))/gm, (all, line: string, next: string) =>
      BEGINS_BLOCK.test(next) || /^[ \t>]*(?:#{1,6}[ \t]|\|)/.test(line) ? all : `${line}\\\n`,
    ),
  );
}

// From the private use area, so no note holds them.
const PART = /\uE000(\d+)\uE001/g;

/** The text line by line, where all of some code or a formula is one sign. `inFull` gives it back. */
function linesOf(markdown: string) {
  const parts = markdownParts(markdown);
  const text = parts.map(({ kind, raw }, i) => (kind === 'text' ? raw : `\uE000${i}\uE001`));
  const inFull = (line: string) => line.replace(PART, (_, i: string) => parts[Number(i)]!.raw);
  return { lines: text.join('').split('\n'), inFull };
}

const ESCAPED = /\\([!-/:-@[-`{-~])/g;
const withoutBackslashes = (text: string) => text.replace(ESCAPED, '$1').replace(/\\$/gm, '');
const INDENT = /^[ \t>]*/;
/** The signs of the lists that a line is in, with a box. */
const MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\](?:[ \t]+|$))?/;
/** A sign that a line only begins with as text: without its backslash it would be a list, or another. */
const FIRST_SIGN = /^(\d{0,9})\\(?=[.)](?:\s|$)|[-+*>](?:\s|$)|#{1,6}(?:\s|$))/;
/** The same, where it would be a list. */
const FIRST_OF_LIST = /^(?:\d{1,9}\\[.)]|\\[-+*])(?:\s|$)/;

interface Line {
  /** Where it is among all lines. */
  at: number;
  /** The spaces, signs of a quote and markers that it begins with. */
  begin: string;
  body: string;
  /** What the body says without backslashes. */
  says: string;
  /** How many markers it begins with. */
  depth: number;
  /** Text in it does not run into what is above it, or under it. */
  isApart: readonly [boolean, boolean];
  /** A line break stands before it, or after it. */
  isBroken: readonly [boolean, boolean];
}

const isBlank = (line: string) => !line.replace(INDENT, '');
/** A line after which, or before which, a paragraph can't go on. One names a box of the note. */
const ENDS_BEFORE =
  /^[ \t>]*(?:$|#{1,6}[ \t]|-{3,}[ \t]*$|\uE000\d+\uE001$|\*\*(?:Note|Tip|Warning):\*\*$)/;
const ENDS_AFTER = /^[ \t>]*(?:$|#{1,6}[ \t]|[-*+][ \t]|1[.)][ \t]|\uE000\d+\uE001$)/;
const IN_LIST = /^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]/;

interface Cut {
  begin: string;
  depth: number;
}
const farIn = (line: string) => INDENT.exec(line)![0].length;
/** Whether a paragraph ends with this line. An item of a list that it is under does that as well. */
const endsBefore = (line: string, next: string) =>
  ENDS_AFTER.test(next) || (IN_LIST.test(next) && farIn(next) < farIn(line));

/** The line cut after its spaces, after each sign of a quote, and after each marker. */
function cuts(line: string): Cut[] {
  const all = [{ begin: /^[ \t]*/.exec(line)![0], depth: 0 }];
  for (;;) {
    const { begin } = all.at(-1)!;
    const [quote] = /^[ \t]*>[ \t]?/.exec(line.slice(begin.length)) ?? [];
    if (!quote) break;
    all.push({ begin: begin + quote, depth: 0 });
  }
  for (;;) {
    const { begin, depth } = all.at(-1)!;
    const [marker] = MARKER.exec(line.slice(begin.length)) ?? [];
    if (!marker) return all;
    all.push({ begin: begin + marker, depth: depth + 1 });
  }
}

/** What the text says, whether its signs have backslashes, and whatever stands between its lines. */
const saysOnly = (markdown: string) =>
  withoutBackslashes(markdown)
    .replace(/\n(?:[ \t>]*\n)+/g, '\n')
    .trim();

/** What a text without backslashes would be formatted as: signs in pairs, and a page to go to. */
const IN_PAIRS = /(\*|_|~~|==|`|\$)(?=\S)[^\n]*?\S\1|\[pp?\.? ?\d/;

/** The Markdown where a sign that has a backslash in the note has it too, in the same words. */
function withOwnSigns(own: string, markdown: string): { markdown: string; stays: string[] } {
  const stays: string[] = [];
  // When nothing else is different it is what they want: lines that they typed become a list.
  if (!own.includes('\\') || saysOnly(own) === saysOnly(markdown)) return { markdown, stays };

  const [was, now] = [linesOf(own), linesOf(markdown)];
  const lineAt = (all: typeof was, at: number, { begin, depth }: Cut): Line => {
    const body = all.lines[at]!.slice(begin.length).replace(/\\$/, '');
    return {
      at,
      begin,
      body,
      says: all.inFull(withoutBackslashes(body)).trim(),
      depth,
      isApart: [
        ENDS_BEFORE.test(all.lines[at - 1] ?? ''),
        endsBefore(all.lines[at]!, all.lines[at + 1] ?? ''),
      ],
      isBroken: [all.lines[at - 1]?.endsWith('\\') === true, all.lines[at]!.endsWith('\\')],
    };
  };
  const a = was.lines.flatMap((line, at) =>
    isBlank(line) ? [] : [lineAt(was, at, cuts(line).at(-1)!)],
  );
  // What looks like a marker in the tutor's text can be a number that the note has as text.
  const b = now.lines.flatMap((line, at) =>
    isBlank(line) ? [] : [cuts(line).map((cut) => lineAt(now, at, cut))],
  );
  const bodies = new Set(a.map(({ body }) => was.inFull(body)));

  /** Which line of the note each is, and whether it says the very same. */
  const isOf: ({ line: Line; as: Line; isSame: boolean } | undefined)[] = b.map(() => undefined);
  const taken = new Set<Line>();
  const pair = (k: number, line: Line, isSame: boolean) => {
    const all = b[k]!;
    const as =
      (isSame && all.find(({ says }) => says === line.says)) ||
      all.findLast(({ depth }) => depth <= line.depth)!;
    isOf[k] = { line, as, isSame };
    taken.add(line);
  };
  const isSame = (line: Line, all: readonly Line[]) => all.some(({ says }) => says === line.says);
  const gaps = differences(a, b, isSame);
  let [i, j] = [0, 0];
  for (const { from, to, end } of [...gaps, { from: a.length, to: a.length, end: b.length }]) {
    while (i < from) pair(j++, a[i++]!, true);
    [i, j] = [to, end];
  }
  // One that moved, and then those that say something else now.
  for (const [k, all] of b.entries()) {
    const line = isOf[k] ? undefined : a.find((one) => !taken.has(one) && isSame(one, all));
    if (line) pair(k, line, true);
  }
  for (const { from, to, start, end } of gaps) {
    for (let k = start; k < end; k++) {
      if (isOf[k]) continue;
      // Of a long note only those near where it would be: to look at all for each takes seconds.
      const near = from + Math.round(((k - start) * (to - from)) / (end - start));
      const others = a
        .slice(Math.max(from, near - NEAR), Math.min(to, near + NEAR))
        .filter((one) => !taken.has(one));
      const line = mostAlike(b[k]![0]!, others);
      if (line) pair(k, line, false);
    }
  }

  const lines = [...now.lines];
  for (const found of isOf) {
    if (!found) continue;
    const { line, as } = found;
    const isBroken = lines[as.at]!.endsWith('\\');
    // Written as the note has it, with all of its signs.
    if (was.inFull(line.body) === now.inFull(as.body)) continue;
    if (!as.body.includes('\\') && bodies.has(now.inFull(as.body))) continue;
    // Beside another line it would run into that one, unless a line break stands between. Lines of
    // a list that stand together, equally far in, are one, and the first of them no text above it.
    const next = now.lines[as.at + 1] ?? '';
    const isInList =
      FIRST_OF_LIST.test(line.body) &&
      IN_LIST.test(next) &&
      !IN_LIST.test(was.lines[line.at + 1] ?? '') &&
      farIn(next) === farIn(now.lines[as.at]!);
    const isAsApart = [0, 1].every(
      (side) =>
        (as.isApart[side] && !(side === 1 && isInList)) ||
        (line.isBroken[side] === true && as.isBroken[side] === true),
    );
    const body = was.inFull(
      as.depth > 0 || isAsApart ? line.body : line.body.replace(FIRST_SIGN, '$1'),
    );
    const theirs = now.inFull(as.body);
    const written =
      found.isSame && linksIn(body) >= linksIn(theirs) ? body : withSignsOf(body, theirs);
    // What the tutor made a link is one.
    if (written === theirs || linksIn(written) < linksIn(theirs)) continue;
    lines[as.at] = as.begin + written + (isBroken ? '\\' : '');
    const isFirst = FIRST_SIGN.test(written) && !FIRST_SIGN.test(theirs);
    if (isFirst || IN_PAIRS.test(theirs.replace(ESCAPED, ''))) stays.push(line.says);
  }
  // A line break stays between two lines that it was between.
  for (const [k, found] of isOf.entries()) {
    const next = isOf[k + 1];
    if (!found || !next || next.as.at !== found.as.at + 1 || next.line.at !== found.line.at + 1)
      continue;
    // Not where the next one is an item of its own by now.
    const isItem = next.as.depth > 0 || IN_LIST.test(lines[next.as.at]!);
    const isBreak = was.lines[found.line.at]!.endsWith('\\') && next.line.depth === 0 && !isItem;
    if (isBreak && !lines[found.as.at]!.endsWith('\\')) lines[found.as.at] += '\\';
  }
  return { markdown: now.inFull(lines.join('\n')), stays };
}

const linksIn = (text: string) => text.match(LINK_RE)?.length ?? 0;
const wordsKnown = new WeakMap<Line, readonly string[]>();
function wordsIn(line: Line): readonly string[] {
  let words = wordsKnown.get(line);
  if (!words) wordsKnown.set(line, (words = line.says.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []));
  return words;
}
const numberOf = ({ says }: Line) => /^\d{1,9}[.)](?=\s)/.exec(says)?.[0];

/** How many lines before and after are looked at for the one that a changed line was. */
const NEAR = 60;

/**
 * The one with the most of its words in the line, if that is half of them or more, or with the same
 * number at its beginning.
 */
function mostAlike(line: Line, others: readonly Line[]): Line | undefined {
  const words = new Set(wordsIn(line));
  let best: { line: Line; share: number } | undefined;
  for (const other of others) {
    const own = wordsIn(other);
    const isNumbered = numberOf(line) !== undefined && numberOf(line) === numberOf(other);
    const same = own.filter((word) => words.has(word)).length / Math.max(1, own.length);
    const share = isNumbered ? 1 + same : same;
    if (share >= 0.5 && share > (best?.share ?? 0)) best = { line: other, share };
  }
  return best?.line;
}

/** The words of a line with the backslashes of another, where a sign stands between the same two. */
function withSignsOf(own: string, line: string): string {
  const signs = (text: string) =>
    text.match(/\\[!-/:-@[-`{-~]|[\p{L}\p{N}\p{M}]+|\s+|[^\p{L}\p{N}\p{M}\s]/gu) ?? [];
  const [a, b] = [signs(own), signs(line)];
  const says = (sign: string) =>
    sign.length > 1 && sign.startsWith('\\') ? sign.slice(1) : sign.trim() || ' ';
  const isOf = new Int32Array(b.length).fill(-1);
  let [i, j] = [0, 0];
  for (const { from, to, end } of [
    ...differences(a, b, (x, y) => says(x) === says(y)),
    { from: a.length, to: a.length, end: b.length },
  ]) {
    while (i < from) isOf[j++] = i++;
    [i, j] = [to, end];
  }
  // With backslashes of their own they know which signs are text, and the others are none.
  const count = (all: readonly string[], sign: string) => all.filter((one) => one === sign).length;
  const isKnown = (sign: string) => count(b, `\\${sign}`) >= count(a, `\\${sign}`);
  const links = new Set(Array.from(line.matchAll(LINK_RE), ({ index }) => index));
  let offset = 0;
  return b
    .map((sign, k) => {
      const at = isOf[k]!;
      const isLink = links.has(offset);
      offset += sign.length;
      if (isLink || at < 0 || a[at] !== `\\${sign}` || isKnown(sign)) return sign;
      const isBefore = k === 0 ? at === 0 : at > 0 && isOf[k - 1] === at - 1;
      const isAfter = k === b.length - 1 ? at === a.length - 1 : isOf[k + 1] === at + 1;
      return isBefore && isAfter ? `\\${sign}` : sign;
    })
    .join('');
}

const NUMBERED = /^([ \t>]*)(\d{1,9})([.)])(?=[ \t])/;
const wordsOf = (line: string) => (line.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).join(' ');

/**
 * The Markdown where a list that does not simply count on is several in a row, so that each number
 * is shown as it was written: 3, 7, 12. One of the note is only a list from which something went, and
 * is counted anew.
 */
function withNumbersAsWritten(own: string, markdown: string): string {
  const inList = new Set(
    own
      .split('\n')
      .flatMap((line) => (NUMBERED.test(line) ? [wordsOf(line.replace(NUMBERED, ''))] : [])),
  );
  const { lines, inFull } = linesOf(markdown);
  const lists: { at: number; sign: string; items: { line: number; number: number }[] }[] = [];
  let open: typeof lists = [];
  for (const [line, says] of lines.entries()) {
    if (!says.replace(/^[ \t>]+/, '')) continue;
    const at = /^[ \t>]*/.exec(says)![0].length;
    const [, , number, sign] = NUMBERED.exec(says) ?? [];
    const list = open.find((one) => one.at === at && one.sign === sign);
    open = open.filter((one) => one.at < at || one === list);
    if (number === undefined) continue;
    if (list) list.items.push({ line, number: Number(number) });
    else {
      const fresh = { at, sign: sign!, items: [{ line, number: Number(number) }] };
      open.push(fresh);
      lists.push(fresh);
    }
  }
  for (const { items } of lists) {
    const steps = items.slice(1).map(({ number }, i) => number - items[i]!.number);
    if (steps.every((step) => step === 1) || steps.every((step) => step === 0)) continue;
    if (items.some(({ line }) => inList.has(wordsOf(lines[line]!.replace(NUMBERED, ''))))) continue;
    let sign = '.';
    for (const [i, { line, number }] of items.entries()) {
      // Another sign begins another list.
      if (i > 0 && steps[i - 1] !== 1) sign = sign === '.' ? ')' : '.';
      lines[line] = lines[line]!.replace(NUMBERED, `$1${number}${sign}`);
    }
  }
  return inFull(lines.join('\n'));
}
