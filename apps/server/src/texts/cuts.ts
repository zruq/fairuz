import { firstFrom, type TextPoint } from '@fairuz/contracts';
import { firstBeginning, offsetOf, type WrittenPart } from './written.ts';

/** About what stands on a page of a book, in characters of the Markdown. */
const USUAL = 2200;
/** A page of the printed book is one here too, unless it is as long as this many usual ones. */
const LONG_PRINTED = 2;
const LEAST = USUAL * 0.5;
const MOST = USUAL * 1.35;
/** A picture on its own takes this much of a page. One in a line of text is part of the line. */
const PICTURE = 700;
/** With fewer characters than this for each picture, a part is made of pictures: scans, plates. */
const LITTLE_TEXT = 100;
/** How far back the end of a sentence is looked for, in a paragraph longer than a page. */
const BACK = USUAL * 0.4;

/** A page of a part: where it begins and ends in the Markdown, and where that is in the text. */
export interface Cut {
  from: number;
  to: number;
  start: TextPoint;
  /** The printed book's page it begins, or goes on with. */
  label: string;
}

const SENTENCE_END = /[.!?。！？؟۔।][”"’'»)\]]?\s?$/u;

/**
 * Cuts a part into pages, once, when its file is added: where the pages of the printed book begin,
 * if it says so, and otherwise about every `USUAL` characters, before a heading or a paragraph.
 */
export function cutPart(
  written: WrittenPart,
  { printed, label }: { printed: ReadonlyArray<TextPoint & { label: string }>; label: string },
): Cut[] {
  const { markdown, at, length, pictures } = written;
  if (!markdown) return [{ from: 0, to: 0, start: { at: 0, picture: 0 }, label }];
  const marks = new Map<number, string>();
  for (const { label: name, ...place } of printed) marks.set(offsetOf(written, place), name);
  const blocks = blocksOf(written);

  const starts: Array<{ from: number; label: string }> = [];
  const bounds = [...new Set([0, ...marks.keys(), markdown.length])].sort((a, b) => a - b);
  let now = label;
  const plates = platesOf(written, blocks);
  bounds.slice(0, -1).forEach((from, i) => {
    now = marks.get(from) ?? now;
    if (plates) {
      const first = firstFrom(plates, from + 1);
      const own = plates.slice(first, firstFrom(plates, bounds[i + 1]!));
      for (const start of [from, ...own]) starts.push({ from: start, label: now });
      return;
    }
    const most = marks.size > 0 ? USUAL * LONG_PRINTED : MOST;
    for (const start of cutBetween(written, blocks, from, bounds[i + 1]!, most)) {
      starts.push({ from: start, label: now });
    }
  });
  const cuts: Cut[] = [];
  starts.forEach(({ from, label: name }, i) => {
    const start = {
      at: from === 0 ? 0 : (at[from] ?? length),
      picture: firstBeginning(pictures, from),
    };
    const cut = { from, to: starts[i + 1]?.from ?? markdown.length, start, label: name };
    const last = cuts.at(-1);
    // With nothing between them but lines and empty rows, two are one: no place is in the first.
    if (last?.start.at === start.at && last.start.picture === start.picture) {
      cuts[cuts.length - 1] = { ...cut, from: last.from };
    } else cuts.push(cut);
  });
  return cuts;
}

/** Where each picture but the first begins, for a part made of little else. */
function platesOf({ length }: WrittenPart, blocks: readonly Block[]): number[] | null {
  // Not those in a line of text, such as formulas that are pictures.
  const plates = blocks.filter(({ isPlate }) => isPlate).map(({ from }) => from);
  return plates.length < 2 || length >= plates.length * LITTLE_TEXT ? null : plates.slice(1);
}

interface Block {
  from: number;
  isHeading: boolean;
  /** Whether it has pictures, and no letter. */
  isPlate: boolean;
  /** How much of a page it takes. */
  weight: number;
}

function blocksOf({ markdown, at, to, blocks, pictures }: WrittenPart): Block[] {
  const starts = new Map<number, boolean>([[0, false]]);
  for (const { from, isHeading } of blocks) starts.set(from, isHeading || starts.get(from)!);
  const all = [...starts].sort(([a], [b]) => a - b);
  let next = 0;
  return all.map(([from, isHeading], i) => {
    const end = all[i + 1]?.[0] ?? markdown.length;
    let alone = 0;
    for (; next < pictures.length && pictures[next]!.from < end; next++) {
      if (pictures[next]!.to > pictures[next]!.from) alone += 1;
    }
    const hasText = alone > 0 && at.slice(from, end).some((place, k) => to[from + k]! > place);
    const isPlate = alone > 0 && !hasText;
    return { from, isHeading, isPlate, weight: end - from + (isPlate ? alone * PICTURE : 0) };
  });
}

function cutBetween(
  written: WrittenPart,
  blocks: readonly Block[],
  from: number,
  end: number,
  most: number,
): number[] {
  const starts = [from];
  let index = firstBeginning(blocks, from);
  // What stands before the first of them belongs to a block that began on the page before.
  let start = from;
  while (true) {
    /** What is on the page before each block after its beginning. */
    let weight = Math.min(blocks[index]?.from ?? end, end) - start;
    const choices: Array<{ index: number; weight: number }> = [];
    let isRest = true;
    let i = index;
    for (; i < blocks.length && blocks[i]!.from < end; i++) {
      if (blocks[i]!.from > start && weight >= LEAST && weight <= MOST) {
        choices.push({ index: i, weight });
      }
      // A block that a bound cuts in two counts up to there.
      weight += Math.min(blocks[i]!.weight, blockEnd(blocks, i, end) - blocks[i]!.from + PICTURE);
      if (weight > most) {
        isRest = false;
        break;
      }
    }
    if (isRest && weight <= most) return starts;
    const heading = choices.findLast((choice) => blocks[choice.index]!.isHeading);
    const near = choices.reduce<(typeof choices)[number] | undefined>(
      (a, b) => (a && Math.abs(a.weight - USUAL) <= Math.abs(b.weight - USUAL) ? a : b),
      undefined,
    );
    const chosen = heading ?? near;
    if (chosen) {
      start = blocks[chosen.index]!.from;
      index = chosen.index;
    } else {
      const next = insideBlock(written, start, end);
      // Something that is one and longer than a page, or pictures one after the other.
      const after = blocks[i + 1]?.from ?? end;
      const cut = next ?? after;
      if (cut >= end || cut <= start) return starts;
      start = cut;
      index = firstBeginning(blocks, cut);
    }
    starts.push(start);
  }
}

const blockEnd = (blocks: readonly Block[], index: number, end: number): number =>
  Math.min(blocks[index + 1]?.from ?? end, end);

/** A place to cut a paragraph longer than a page: after a sentence, or else after a word. */
function insideBlock(written: WrittenPart, start: number, end: number): number | null {
  const { markdown, formulas, pictures } = written;
  const target = start + USUAL;
  if (target >= end) return null;
  const isWhole = (cut: number) =>
    [formulas, pictures].every(
      (atoms) => !((atoms[firstBeginning(atoms, cut) - 1]?.to ?? 0) > cut),
    );
  let word: number | null = null;
  for (let cut = target; cut > target - BACK; cut--) {
    if (!isWhole(cut)) continue;
    if (SENTENCE_END.test(markdown.slice(Math.max(start, cut - 3), cut))) return cut;
    if (word === null && /\s/.test(markdown[cut - 1]!)) word = cut;
  }
  if (word !== null) return word;
  for (let cut = target; cut < end; cut++) if (isWhole(cut)) return cut;
  return null;
}
