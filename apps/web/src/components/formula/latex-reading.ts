import katex, { type KatexOptions } from 'katex';
import { emptyParts, type LatexOutline, latexOutline, latexTokens } from './latex-source.ts';

/** Marks of ours in the drawn formula. */
const PLACE_CLASS = 'formula-at-';
const SLOT = '\\htmlClass{formula-slot}{\\square}';
const place = (at: number) => `\\htmlClass{${PLACE_CLASS}${at}}{}`;
/** Nothing else gets to set a class: any other one could lay the formula over the whole window. */
const isOurs = (name: unknown) =>
  typeof name === 'string' && /^formula-(?:slot|at-\d+)$/.test(name);

/** Trying where a mark can go ends here; the caret then goes to the next place that is known. */
const MAX_TRIES = 48;
const MAX_REPAIRS = 8;
/** How KaTeX says that a command or a script has no value: at the end, or at what comes instead. */
const IS_MISSING_VALUE =
  /^Expected group|macro argument|^Expected '\{'|^Extra \}|^Got function|^Expected 'EOF', got '(?:&|\\)/;

export interface LatexProblem {
  kind: 'command' | 'environment' | 'brace' | 'other';
  from: number;
  to: number;
  /** As it is written: `\foo`, or the name of an environment. */
  text: string;
}

export interface LatexReading {
  source: string;
  outline: LatexOutline;
  /** What to show: a box is in every part that is still empty. Null if it cannot be drawn. */
  html: string | null;
  /** The same with the places of `places` in it, to be laid out and measured but not seen. */
  measured: string | null;
  /** Where in the source the caret has a place of its own in the drawing, in order. */
  places: number[];
  problem: LatexProblem | null;
}

/** Something to write into the source at `at`, without changing it. */
interface Addition {
  at: number;
  text: string;
}

const drawing = (display: boolean): KatexOptions => ({
  displayMode: display,
  // Unknown commands are drawn as they are written; anything else throws while parsing.
  throwOnError: false,
  errorColor: 'var(--formula-unknown)',
  strict: false,
  trust: (context) => context.command === '\\htmlClass' && isOurs(context.class),
});

/** KaTeX's own parser. It is not in its types, so an upgrade is checked by the tests. */
const parse = (katex as unknown as { __parse: (tex: string, options: KatexOptions) => unknown })
  .__parse;

type Tree = { type?: unknown; body?: unknown; attributes?: { class?: unknown } };
const isMark = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  (value as Tree).type === 'html' &&
  isOurs((value as Tree).attributes?.class);

/** What a formula says, whatever marks of ours are in it and whatever braces are around one sign. */
function meaning(tex: string, options: KatexOptions): string | null {
  try {
    return JSON.stringify(parse(tex, options), (key, value: unknown) => {
      if (key === 'loc') return undefined;
      const kept = Array.isArray(value) ? value.filter((item) => !isMark(item)) : value;
      return alone(kept);
    });
  } catch {
    return null;
  }
}

function alone(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || (value as Tree).type !== 'ordgroup') {
    return value;
  }
  const { body } = value as Tree;
  if (!Array.isArray(body)) return value;
  const rest = body.filter((item) => !isMark(item));
  return rest.length === 1 ? alone(rest[0]) : value;
}

interface Marks {
  /** Places in front of what stands there. */
  places?: ReadonlySet<number>;
  /** Places at one sign without braces, such as the 2 in `x^2`, by where the sign ends. */
  wrapped?: ReadonlyMap<number, number>;
  /** Where a box shows that something is still to be filled in. */
  slots?: ReadonlySet<number>;
}

/** The source with all that is added to it. */
function write(source: string, additions: readonly Addition[], marks: Marks = {}): string {
  const { places, wrapped, slots } = marks;
  const wrapEnds = new Set(wrapped?.values());
  let out = '';
  for (let at = 0; at <= source.length; at += 1) {
    if (wrapEnds.has(at)) out += '}';
    const here = additions.filter((addition) => addition.at === at);
    const mark = places?.has(at) || wrapped?.has(at) ? place(at) : '';
    // The caret is in what is missing, not in front of it.
    const isInside = here[0]?.text === '{}';
    if (!isInside) out += wrapped?.has(at) ? `{${mark}` : mark;
    if (slots?.has(at)) out += SLOT;
    here.forEach(({ text }, i) => {
      if (text !== '{}') out += text;
      else out += `{${isInside && i === 0 ? mark : ''}${slots ? SLOT : ''}}`;
    });
    if (at < source.length) out += source[at];
  }
  return out;
}

/** Adds to a list in order, before what is already added at the same place. */
function addFirst(additions: readonly Addition[], addition: Addition): Addition[] {
  const next = additions.findIndex(({ at }) => at >= addition.at);
  return additions.toSpliced(next < 0 ? additions.length : next, 0, addition);
}

/** Where in the source a place of the written-out text is, and after how many additions there. */
function locate(source: string, additions: readonly Addition[], position: number) {
  let length = 0;
  for (let at = 0; at <= source.length; at += 1) {
    const here = additions.filter((addition) => addition.at === at);
    for (let i = 0; i < here.length; i += 1) {
      if (length >= position) return { at, after: i };
      length += here[i]!.text.length;
    }
    if (length >= position) return { at, after: here.length };
    length += 1;
  }
  return { at: source.length, after: additions.length };
}

interface KatexError {
  position?: number;
  length?: number;
  rawMessage?: string;
}

function errorOf(tex: string, options: KatexOptions): KatexError | null {
  try {
    parse(tex, options);
    return null;
  } catch (err) {
    return err as KatexError;
  }
}

/**
 * Closes what is open and fills in what a command still waits for, so that a formula can be drawn
 * while it is being written. Null when that is not enough.
 */
function complete(
  source: string,
  outline: LatexOutline,
  slash: number | null,
  options: KatexOptions,
): Addition[] | null {
  // `\verb|{|` is whole, whatever its braces look like.
  if (slash === null && !errorOf(source, options)) return [];
  if (outline.stray) return null;
  let additions: Addition[] = outline.closers;
  // With a space after it, a `\` that has no name yet is a space.
  if (slash !== null) additions = addFirst(additions, { at: slash, text: ' ' });
  // What is added at the end must not become part of a comment.
  if (outline.tokens.at(-1)?.kind === 'comment') {
    additions = addFirst(additions, { at: source.length, text: '\n' });
  }
  let error = errorOf(write(source, additions), options);
  for (let i = 0; error && i < MAX_REPAIRS; i += 1) {
    const { position, length = 0, rawMessage = '' } = error;
    if (position === undefined || !IS_MISSING_VALUE.test(rawMessage)) return null;
    let best: { additions: Addition[]; error: KatexError | null } | null = null;
    for (const end of new Set([position, position + length])) {
      const spot = locate(source, additions, end);
      const index = additions.findIndex((addition) => addition.at >= spot.at);
      const start = index < 0 ? additions.length : index;
      const tried = additions.toSpliced(start + spot.after, 0, { at: spot.at, text: '{}' });
      const left = errorOf(write(source, tried), options);
      // One that gets further, past the braces themselves, is a step.
      const isStep =
        !left || (left.position ?? 0) > end + 2 || /end of input/.test(left.rawMessage ?? '');
      if (isStep && (!best || !left)) best = { additions: tried, error: left };
      if (!left) break;
    }
    if (!best) return null;
    ({ additions, error } = best);
  }
  return error ? null : additions;
}

const takesValueCache = new Map<string, boolean>();

/** Whether a command waits for a value, as `\frac` does and `\alpha` does not. */
function takesValue(command: string): boolean {
  let takes = takesValueCache.get(command);
  if (takes === undefined) {
    const options = drawing(false);
    takes =
      errorOf(command, options) !== null &&
      [`${command}{}`, `${command}{}{}`].some((tex) => errorOf(tex, options) === null);
    takesValueCache.set(command, takes);
  }
  return takes;
}

/** Whether a command is one as it stands, such as `\R`, whatever else begins like it. */
export function isCommand(name: string): boolean {
  const options = { ...drawing(false), throwOnError: true };
  return [name, `${name}{}`, `${name}{}{}`].some((tex) => errorOf(tex, options) === null);
}

/** Where the caret may get a place, before trying: `wrapped` are signs that stand without braces. */
function candidates({ tokens, names }: LatexOutline, additions: readonly Addition[]) {
  // What is filled in is there to be written in.
  const places = [0, ...additions.flatMap(({ at, text }) => (text === '{}' ? [at] : []))];
  const wrapped = new Map<number, number>();
  const written = tokens.filter((token) => token.kind !== 'space');
  let next = 0;
  for (const { to, kind } of tokens) {
    if (kind !== 'space') next += 1;
    if (names.some((name) => name.from <= to && to < name.to)) continue;
    const before = written[next - 1];
    const after = written[next];
    if (before?.kind === 'comment') continue;
    const waits =
      before?.kind === 'script' || (before?.kind === 'command' && takesValue(before.text));
    if (waits && after && (after.kind === 'text' || after.kind === 'command')) {
      wrapped.set(to, after.to);
      continue;
    }
    if (waits && after) continue;
    // In front of these it would become what they are about.
    if (after?.kind === 'script' || after?.text === "'") continue;
    if (after?.kind === 'open' && before && before.kind !== 'open' && before.kind !== 'text') {
      continue;
    }
    if (before && /^\\(?:begin|end|left|right|middle)$/.test(before.text)) continue;
    places.push(to);
  }
  return { places, wrapped };
}

/** The candidates that change nothing about the formula. */
function goodPlaces(
  source: string,
  outline: LatexOutline,
  additions: readonly Addition[],
  options: KatexOptions,
) {
  const said = meaning(write(source, additions), options);
  const all = candidates(outline, additions);
  const marksOf = (list: readonly number[]) => ({
    places: new Set(list.filter((at) => !all.wrapped.has(at))),
    wrapped: new Map(
      list.flatMap((at) => {
        const end = all.wrapped.get(at);
        return end === undefined ? [] : [[at, end] as const];
      }),
    ),
  });
  let tries = 0;
  const works = (list: readonly number[]) => {
    tries += 1;
    return meaning(write(source, additions, marksOf(list)), options) === said;
  };
  /** Halves the list until what does not work is found. */
  const sift = (list: readonly number[]): number[] => {
    if (list.length === 0 || tries >= MAX_TRIES) return [];
    if (works(list)) return [...list];
    if (list.length === 1) return [];
    const middle = list.length >> 1;
    return [...sift(list.slice(0, middle)), ...sift(list.slice(middle))];
  };
  const sorted = [...new Set([...all.places, ...all.wrapped.keys()])].toSorted((a, b) => a - b);
  const good = sift(sorted);
  // Halves that work alone can still be at odds.
  const kept = good.length === sorted.length || works(good) ? good : [];
  return { places: kept, marks: marksOf(kept) };
}

function problemOf(
  source: string,
  { stray }: LatexOutline,
  additions: readonly Addition[],
  isDrawn: boolean,
  options: KatexOptions,
): LatexProblem | null {
  if (stray && !isDrawn) {
    return { kind: 'brace', from: stray.from, to: stray.to, text: stray.text };
  }
  const error = errorOf(write(source, additions), { ...options, throwOnError: true });
  if (!error) return null;
  const from = locate(source, additions, error.position ?? 0).at;
  const to = Math.min(source.length, from + (error.length ?? 0));
  const message = error.rawMessage ?? '';
  const command = /^Undefined control sequence: (\\.+)/.exec(message)?.[1];
  if (command) return { kind: 'command', from, to: from + command.length, text: command };
  if (isDrawn) return null;
  const environment = /^No such environment: (.+)/.exec(message)?.[1];
  if (environment) return { kind: 'environment', from, to, text: environment };
  return { kind: 'other', from, to, text: source.slice(from, to) };
}

/** Without the space around it, and without a `\` at its end that nothing came after. */
function tidy(latex: string): string {
  const trimmed = latex.trim();
  const slashes = /\\*$/.exec(trimmed)![0].length;
  return slashes % 2 === 1 ? trimmed.slice(0, -1).trimEnd() : trimmed;
}

/** In a sentence a formula is saved on one line: only there does it read as one again. */
function onOneLine(latex: string): string {
  let line = '';
  let isAfterComment = false;
  for (const { kind, to, text } of latexTokens(latex)) {
    if (kind === 'comment' && to < latex.length) {
      // It would go on to the end of that line.
      isAfterComment = true;
    } else if (kind === 'space' && isAfterComment) {
      // The line goes on right where it was, but `\pi` and `x` must not become `\pix`.
      if (/\\[a-zA-Z]+$/.test(line)) line += ' ';
      isAfterComment = false;
    } else {
      // Also after a `\`, which is a space of its own there.
      line += kind === 'space' && text.includes('\n') ? ' ' : text.replace('\n', ' ');
    }
  }
  return line;
}

/** The formula as it is saved: what is still missing is filled in, and what is there stays. */
export function finishedLatex(source: string, display: boolean): string {
  if (!source.trim()) return '';
  const additions = complete(source, latexOutline(source), null, drawing(display));
  const whole = tidy(additions ? write(source, additions) : source);
  return display ? whole : onOneLine(whole);
}

/** Null when KaTeX cannot draw it, which must not take the page along. */
function drawn(tex: string, options: KatexOptions): string | null {
  try {
    const html = katex.renderToString(tex, { ...options, output: 'html' });
    return html.includes('class="katex-error"') ? null : html;
  } catch {
    return null;
  }
}

/** Everything there is to show about LaTeX that is being written. For `slash`, see `latexTokens`. */
export function readLatex(
  source: string,
  display: boolean,
  slash: number | null = null,
): LatexReading {
  const options = drawing(display);
  const outline = latexOutline(source, slash);
  const isEmpty = !source.trim();
  const additions = isEmpty ? [{ at: 0, text: '{}' }] : complete(source, outline, slash, options);
  const problem = isEmpty
    ? null
    : problemOf(source, outline, additions ?? outline.closers, additions !== null, options);
  if (!additions) {
    return { source, outline, html: null, measured: null, places: [], problem };
  }
  const slots = new Set(emptyParts(source, outline).map((part) => part.to));
  const { places, marks } = isEmpty
    ? { places: [0], marks: { places: new Set([0]) } }
    : goodPlaces(source, outline, additions, options);
  // Not every value can have a box in it: the columns of an `array` are letters only.
  const draw = (written: Marks) =>
    drawn(write(source, additions, { ...written, slots }), options) ??
    drawn(write(source, additions, written), options);
  return {
    source,
    outline,
    html: draw({}),
    measured: draw(marks),
    places,
    problem,
  };
}

/** The place that shows where `caret` is: inside of a word or before a brace, the next one. */
export function placeFor(places: readonly number[], caret: number): number | null {
  return places.find((at) => at >= caret) ?? places.at(-1) ?? null;
}

/** The place a mark in the drawing stands for. */
export function placeOfClass(className: string): number | null {
  const match = new RegExp(`${PLACE_CLASS}(\\d+)`).exec(className);
  return match ? Number(match[1]) : null;
}

export const PLACE_SELECTOR = `[class*='${PLACE_CLASS}']`;
