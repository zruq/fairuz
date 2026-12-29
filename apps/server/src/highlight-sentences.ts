import type { Crop, MarkedText } from '@fairuz/contracts';
import type { FairuzDatabase } from './db.ts';
import type { TextFiles } from './resources/text-files.ts';

/**
 * The sentences that highlights stand in: a few words out of the middle of one say little alone. A
 * highlight is left out where its place is not clear, or where its page has no text, as in a scan.
 */
export async function highlightSentences(
  db: FairuzDatabase,
  texts: Pick<TextFiles, 'open'>,
  projectId: string,
): Promise<MarkedText[]> {
  const crops = db
    .listCrops({ projectId })
    // A formula or a table is read as it was written, and not as one line of the page.
    .filter(({ captureKind, written }) => captureKind === 'text_highlight' && !written);
  const pages = Map.groupBy(crops, ({ resourceId, pageNum }) => `${resourceId} ${pageNum}`);
  const found: MarkedText[] = [];
  for (const onPage of pages.values()) {
    const { resourceId, pageNum } = onPage[0]!;
    const file = (await texts.open(resourceId))?.file;
    const extent = file?.extentOf(pageNum);
    const text = extent ? file!.wordsAt(extent) : asRead(db.getPageText(resourceId, pageNum) ?? '');
    const letters = lettersOf(text);
    const places = onPage.flatMap((crop) => {
      const near = nearIn(crop, letters.text.length, extent?.start ?? 0);
      const place = placeOf(letters, lettersOf(crop.extractedText).text, near);
      return place ? [{ id: crop.id, ...place }] : [];
    });
    found.push(...markedIn(text, places));
  }
  return found;
}

/** What a PDF has where a line break cuts a word in two. */
const HYPHENS = ['\u0002', '\u00ad', '\ufffe'];
const CUT = new RegExp(`[${HYPHENS.join('')}]\\s*`, 'gu');

/** A page of a PDF on one line, with words that were cut in two put together again. */
export const asRead = (text: string): string => text.replace(CUT, '').replace(/\s+/gu, ' ').trim();

/** Without spaces, which differ from one reading of a page to the next, and where each letter is. */
interface Letters {
  text: string;
  /** Of each: where in the text it begins, and what comes after it. */
  from: number[];
  to: number[];
}

function lettersOf(text: string): Letters {
  let letters = '';
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  for (const char of text) {
    // A ligature is its letters, and an italic letter of a formula the plain one.
    const plain = /\s/u.test(char) || HYPHENS.includes(char) ? '' : char.normalize('NFKC');
    letters += plain;
    for (let n = 0; n < plain.length; n++) {
      from.push(i);
      to.push(i + char.length);
    }
    i += char.length;
  }
  return { text: letters, from, to };
}

/** About which letter of its page a highlight begins at, and whether that is exact. */
function nearIn({ spot }: Crop, letters: number, start: number): { at: number; isExact: boolean } {
  if (spot.in === 'text') return { at: spot.start - start, isExact: true };
  const { y, height } = spot.boxes[0] ?? spot.bbox;
  return { at: (y + height / 2) * letters, isExact: false };
}

/** Of a guess, how far off it can be, as a share of the page. */
const MOST_OFF = 0.2;

function placeOf(
  page: Letters,
  words: string,
  near: { at: number; isExact: boolean },
): { from: number; to: number } | null {
  if (!words) return null;
  const all: number[] = [];
  for (let i = page.text.indexOf(words); i >= 0; i = page.text.indexOf(words, i + 1)) all.push(i);
  const off = (i: number) => Math.abs(i - near.at);
  const [first, second] = all.toSorted((a, b) => off(a) - off(b));
  if (first === undefined) return null;
  // The same words twice in one place of the page: a wrong sentence is worse than none.
  if (second !== undefined && !near.isExact) {
    if (off(first) > page.text.length * MOST_OFF || off(first) * 2 > off(second)) return null;
  }
  return { from: page.from[first]!, to: page.to[first + words.length - 1]! };
}

/** This much of a sentence is shown before and after what was highlighted, at most. */
const MOST_AROUND = 260;

interface Place {
  id: string;
  from: number;
  to: number;
}

/** Those in the same sentence, or in some that touch, are in one text. */
export function markedIn(text: string, places: readonly Place[]): MarkedText[] {
  if (places.length === 0) return [];
  const sentences = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)]
    .map(({ index, segment }) => ({ from: index, to: index + segment.trimEnd().length }))
    .filter(({ from, to }) => to > from);
  const stretches: { from: number; to: number; highlights: Place[] }[] = [];
  for (const place of places.toSorted((a, b) => a.from - b.from || a.to - b.to)) {
    const first = sentences.find(({ to }) => to > place.from);
    const last = sentences.findLast(({ from }) => from < place.to);
    const from = Math.min(place.from, Math.max(first?.from ?? 0, place.from - MOST_AROUND));
    const to = Math.max(place.to, Math.min(last?.to ?? text.length, place.to + MOST_AROUND));
    const before = stretches.at(-1);
    if (before && from < before.to) {
      before.to = Math.max(before.to, to);
      before.highlights.push(place);
    } else stretches.push({ from, to, highlights: [place] });
  }
  const isSentenceStart = (at: number) => sentences.some(({ from }) => from === at);
  const isSentenceEnd = (at: number) => sentences.some(({ to }) => to === at);
  return stretches.map(({ from, to, highlights }) => {
    const first = highlights[0]!;
    const last = Math.max(...highlights.map((one) => one.to));
    let start = from;
    let end = to;
    // One that was too long goes on from a whole word.
    if (!isSentenceStart(from)) while (start < first.from && !isSpaceAt(text, start - 1)) start++;
    if (!isSentenceEnd(to)) while (end > last && !isSpaceAt(text, end)) end--;
    const [head, tail] = [isSentenceStart(start) ? '' : '…', isSentenceEnd(end) ? '' : '…'];
    const by = head.length - start;
    return {
      text: `${head}${text.slice(start, end).trimEnd()}${tail}`.replaceAll('\n', ' '),
      highlights: highlights.map((one) => ({
        id: one.id,
        from: one.from + by,
        to: one.to + by,
      })),
    };
  });
}

const isSpaceAt = (text: string, at: number) => /\s/u.test(text[at] ?? ' ');
