import { getSystemErrorMap } from 'node:util';
import { PLUGIN_SCHEME } from '@fairuz/contracts';
import { APP_SCHEME } from './bootstrap.ts';

/**
 * What may be written into the log. An error can carry anything in its words: the title of a
 * book, a line of a chat, a key. So none of its words are taken over. Those that are known are written
 * again from the lists here, and of all others there is only the kind of error and where in the code
 * it came from, which tells the same.
 */

const GONE = '‹…›';
/** Before any pattern looks at it: a long line would keep the whole app waiting. */
const MAX_LINE = 1_000;
const MAX_LINES = 200;

/** Folders by the name they have in the log. */
export interface KnownPlaces {
  app: readonly string[];
  data: string;
  home: string;
  user: string;
}

/** What engines, browsers and libraries say, as far as it helps, and the part of it that is fixed. */
const KNOWN_WORDS: readonly [RegExp, string][] = [
  [/^Cannot read propert(?:y|ies) .*\bundefined\b/u, 'Cannot read properties of undefined'],
  [/^Cannot read propert(?:y|ies) .*\bnull\b/u, 'Cannot read properties of null'],
  [/^Cannot set propert(?:y|ies) .*\bundefined\b/u, 'Cannot set properties of undefined'],
  [/^Cannot set propert(?:y|ies) .*\bnull\b/u, 'Cannot set properties of null'],
  [/ is not a function\b/u, 'is not a function'],
  [/ is not a constructor\b/u, 'is not a constructor'],
  [/ is not iterable\b/u, 'is not iterable'],
  [/ is not defined$/u, 'is not defined'],
  [/^Cannot access .* before initialization$/u, 'Cannot access before initialization'],
  [/^Assignment to constant variable/u, 'Assignment to constant variable'],
  [/^Cannot destructure /u, 'Cannot destructure'],
  [/^Converting circular structure to JSON/u, 'Converting circular structure to JSON'],
  [/^Illegal invocation/u, 'Illegal invocation'],
  [/could not be cloned/u, 'could not be cloned'],
  [/^Unexpected end of JSON input/u, 'Unexpected end of JSON input'],
  [/is not valid JSON$|^Unexpected token .* in JSON/u, 'not valid JSON'],
  [/^Maximum call stack size exceeded/u, 'Maximum call stack size exceeded'],
  [/^Invalid array length/u, 'Invalid array length'],
  [/^Invalid string length/u, 'Invalid string length'],
  [/^Invalid time value/u, 'Invalid time value'],
  [/^Invalid (?:URL|url)\b/u, 'Invalid URL'],
  [/^Array buffer allocation failed/u, 'Array buffer allocation failed'],
  [/^Failed to fetch dynamically imported module/u, 'Failed to fetch a module'],
  [/^Failed to fetch\b|^fetch failed\b/u, 'fetch failed'],
  [/^The operation was aborted/u, 'The operation was aborted'],
  [/^database is locked/u, 'database is locked'],
  [/^database disk image is malformed/u, 'database disk image is malformed'],
  [/^disk I\/O error/u, 'disk I/O error'],
  [/^database or disk is full/u, 'database or disk is full'],
  [/^(?:UNIQUE|FOREIGN KEY|NOT NULL|CHECK) constraint failed/u, 'constraint failed'],
  [/^no such (?:table|column)/u, 'no such table or column'],
];
/** `ENOENT` and the like, with the words the system has for them. */
const SYSTEM_ERRORS = new Map<string, string>([
  ...getSystemErrorMap().values(),
  ['ENOTFOUND', 'address not found'],
]);
const SYSTEM_CALLS =
  /^(?:access|open|stat|lstat|read|write|mkdir|rmdir|unlink|scandir|copyfile|rename|symlink|link|realpath|readlink|utime|chmod|watch|cp|rm|mkdtemp|spawn|connect|listen|kill|getaddrinfo)$/u;
const NODE_CODE = /^ERR_[A-Z0-9_]{2,60}$/u;
/** What kind of file it was can be the reason. A name can end in anything, so these are listed. */
const FILE_KIND =
  /\.(?:pdf|epub|md|txt|html?|docx?|pptx?|xls[xm]?|csv|tsv|odt|odp|ods|jpe?g|png|webp|heic|svg|zip|json|sqlite(?:-wal|-shm)?|m?js|css|exe|deb|dmg)(?=['"]?$)/iu;

const NAMED_ERROR =
  /(?:^|(?<=[\s:([]))((?:[A-Z]\w{0,60})?(?:Error|Exception|Warning))( \[[^\]]*\])?(?:: |$)/u;
/** A place in code, and not a line of somebody's text that happens to begin with “at”. */
const FRAME =
  /^\s+at (?:async )?((?:(?:new|get|set|static) )?[\w$.<>#]{1,120}(?: \[as [\w$.]{1,60}\])? \()?((?:file:|node:|https?:|fairuz(?:-plugin)?:|[A-Za-z]:[\\/]|\/)\S[^\n]*:\d+:\d+|<anonymous>(?::\d+:\d+)?|native)\)?$/u;
/** What Node prints below an error. */
const PROPERTY =
  /^\s*(?:(code|syscall): '(\w{2,64})'|(?:errno|errcode|status|statusCode): -?\d{1,10}),?$/u;
const CAUSE = /^\s*\[cause\]: (.*)$/u;
const OURS = /^(?:\[fairuz(?:\/\w+)?\] |\(node:\d+\) (?:\[\w+\] )?[A-Z]\w{0,60}Warning: )/u;
/** Ours, with something after the colon that is no error and still only from us. */
const OUR_FACTS =
  /^\[fairuz\] (?:a reply failed|the local server stopped by itself): |^\[fairuz\/rpc\] [\w.]+ failed: [a-z_]+$/u;
/** What nobody caught, and what React and Node print of an error. */
const BARE_ERROR =
  /^(?:Uncaught (?:\(in promise\) )?)?(?:[A-Z]\w{0,60})?(?:Error|Exception)(?: \[[^\]]*\])?(?:: |$)/u;

const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/** A folder as it can stand in a text: with either slash, doubled, or as part of an address. */
function placePattern(path: string): RegExp | null {
  const parts = path.split(/[\\/]+/u).filter(Boolean);
  if (parts.length === 0) return null;
  const encoded = parts.map((part) => {
    const other = encodeURIComponent(part);
    return other === part ? escaped(part) : `(?:${escaped(part)}|${escaped(other)})`;
  });
  // Without its beginning, `/root` would be found in every “root”. On Windows that is the drive.
  const start = /^[\\/]/u.test(path)
    ? String.raw`(?:file://)?[\\/]{1,2}`
    : String.raw`(?:file:/{2,3})?(?<![\w.])`;
  const folders = encoded.join(String.raw`[\\/]{1,2}`);
  return new RegExp(String.raw`${start}${folders}(?![\w.-])`, 'giu');
}

export class LogText {
  #places: [RegExp, string][];

  constructor({ app, data, home, user }: KnownPlaces) {
    const named: [string, string][] = [
      ...app.map((path): [string, string] => [path, '‹app›']),
      [data, '‹data›'],
      [home, '~'],
    ];
    // One can be in another: the longer ones first.
    this.#places = named
      .toSorted(([one], [other]) => other.length - one.length)
      .flatMap(([path, name]) => {
        const pattern = placePattern(path);
        return pattern ? [[pattern, name] as [RegExp, string]] : [];
      });
    // Too short a name would be found in any word.
    if (user.length > 2) {
      const name = new RegExp(
        String.raw`(?<![\p{L}\p{N}_])${escaped(user)}(?![\p{L}\p{N}_])`,
        'giu',
      );
      this.#places.push([name, '‹user›']);
    }
  }

  /**
   * What the server or the shell printed, or one message of the window. Null when none of it may be
   * kept.
   */
  entry(text: string, { from }: { from: 'process' | 'window' }): string | null {
    const kept: string[] = [];
    let wasLeftOut = false;
    for (const line of text.split(/\r?\n/u, MAX_LINES)) {
      if (!line.trim()) continue;
      const clean = this.#line(line.slice(0, MAX_LINE));
      if (clean !== null) kept.push(clean);
      // Not one of ours, so the rest of it is not either.
      else if (kept.length === 0 && from === 'window') return null;
      // Once, so that it can be seen that there was more.
      else if (!wasLeftOut && kept.length > 0) kept.push(`  ${GONE}`);
      wasLeftOut = clean === null;
    }
    return kept.length > 0 ? kept.join('\n') : null;
  }

  #line(line: string): string | null {
    const [, caller = '', place] = FRAME.exec(line) ?? [];
    if (place) return `    at ${caller}${this.#place(place)}${caller ? ')' : ''}`;
    const [property, name = '', value = ''] = PROPERTY.exec(line) ?? [];
    if (property) {
      const isKnown =
        name === 'code'
          ? SYSTEM_ERRORS.has(value) || NODE_CODE.test(value)
          : SYSTEM_CALLS.test(value);
      return name === '' || isKnown ? `  ${line.trim()}` : null;
    }
    const cause = CAUSE.exec(line)?.[1];
    if (cause !== undefined)
      return `  cause: ${BARE_ERROR.test(cause) ? this.#words(cause) : GONE}`;
    return OURS.test(line) || BARE_ERROR.test(line) ? this.#words(line) : null;
  }

  /** Our words up to the first colon, and of what comes after it only what is known. */
  #words(line: string): string {
    if (OUR_FACTS.test(line)) return this.plain(line);
    const error = NAMED_ERROR.exec(line);
    const colon = line.indexOf(': ');
    if (!error || (colon >= 0 && colon < error.index - 2)) {
      return colon < 0 ? this.plain(line) : `${this.plain(line.slice(0, colon))}: ${GONE}`;
    }
    const [all, name = '', code = ''] = error;
    const before = this.plain(line.slice(0, error.index));
    const known = NODE_CODE.test(code.slice(2, -1)) ? code : '';
    const said = line.slice(error.index + all.length);
    return `${before}${before ? ' ' : ''}${name}${known}: ${knownWords(said) ?? GONE}`;
  }

  /** Where in the code. Only of Fairuz itself and of plugins which file it was. */
  #place(place: string): string {
    if (/^(?:node:|<anonymous>|native)/u.test(place)) return place;
    const at = /:\d+:\d+$/u.exec(place)?.[0] ?? '';
    const file = place.slice(0, place.length - at.length);
    const known = /^https?:|^fairuz/u.test(file) ? shortLink(file, true) : this.#named(file);
    return `${/^‹(?:app|plugin|local)›/u.test(known) ? known : '‹file›'}${at}`;
  }

  /**
   * A line in anybody's words, such as our own or what an error on the screen says: without what is
   * quoted, files, links, addresses, keys and words in other scripts.
   */
  plain(text: string): string {
    return text
      .split(/\r?\n/u, MAX_LINES)
      .map((line) => this.#plainLine(line.slice(0, MAX_LINE)))
      .join('\n')
      .trim();
  }

  #plainLine(line: string): string {
    const unquoted = withoutQuotes(line)
      .replaceAll(LINK, (link) => shortLink(link, false))
      .replaceAll(EMAIL, '‹address›')
      .replaceAll(NAMED_SECRET, `$1${GONE}`)
      .replaceAll(SECRET, GONE)
      .replaceAll(LONG_CODE, (code) => (UUID.test(code) ? code : GONE));
    return this.#named(unquoted)
      .replaceAll(ANY_PATH, (path) => {
        const place = /^(?:‹\w+›|~)/u.exec(path)?.[0];
        return place
          ? `${place}/${GONE}`
          : `‹file›${FILE_KIND.exec(path)?.[0].toLowerCase() ?? ''}`;
      })
      .replaceAll(OTHER_SCRIPT, GONE)
      .trimEnd();
  }

  #named(text: string): string {
    let known = text;
    for (const [pattern, name] of this.#places) known = known.replaceAll(pattern, name);
    return known;
  }
}

/** Never the words themselves, only the ones of the lists above that they are like. */
function knownWords(said: string): string | null {
  const react = /^Minified React error #\d{1,4}\b/u.exec(said)?.[0];
  if (react) return react;
  const net = /^(?:net::)?ERR_[A-Z][A-Z_]{2,60}\b/u.exec(said)?.[0];
  if (net) return net;
  const status = /^[45]\d\d\b/u.exec(said)?.[0];
  if (status) return status;
  const system = /\bE[A-Z][A-Z0-9_]+\b/gu;
  for (const [code] of said.matchAll(system)) {
    const words = SYSTEM_ERRORS.get(code);
    if (words === undefined) continue;
    // In the words of Node: `ENOENT: no such file…, open '…'`, or `connect ECONNREFUSED …`.
    const isNodes = said.startsWith(`${code}: `) || SYSTEM_CALLS.test(said.split(' ')[0] ?? '');
    if (!isNodes) continue;
    const call = said.startsWith(code) ? /, (\w+)(?: '|$)/u.exec(said)?.[1] : said.split(' ')[0];
    const kind = FILE_KIND.exec(said)?.[0].toLowerCase();
    return [
      `${code}: ${words}`,
      call && SYSTEM_CALLS.test(call) ? `, ${call}` : '',
      kind ? ` ‹file›${kind}` : '',
    ].join('');
  }
  return KNOWN_WORDS.find(([pattern]) => pattern.test(said))?.[1] ?? null;
}

/** An apostrophe within a word opens no quote and closes none. */
const QUOTE = /["`“”„«»‘‚]|(?<![\p{L}\p{N}])['’]|['’](?![\p{L}\p{N}])/gu;

/** From the first to the last: what is quoted can have quotes in it, or its end was cut off. */
function withoutQuotes(line: string): string {
  const quotes = [...line.matchAll(QUOTE)];
  const [first] = quotes;
  if (!first) return line;
  const last = quotes.at(-1)!;
  const end = quotes.length > 1 ? last.index + 1 : line.length;
  return `${line.slice(0, first.index)}${GONE}${line.slice(end)}`;
}

const LINK = /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s'"`<>)\]}]+/giu;
const SERVICES =
  /^(?:api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|openrouter\.ai|github\.com|reports\.fairuz\.app)$/u;

/** Which service it was, and only of those that Fairuz itself uses. A place in code has its path. */
function shortLink(link: string, isCode: boolean): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return '‹link›';
  }
  if (url.protocol === 'file:') return '‹file›';
  const path = isCode ? url.pathname : '';
  if (url.protocol === `${PLUGIN_SCHEME}:`) return `‹plugin›/${url.host}${path}`;
  if (url.protocol === `${APP_SCHEME}:`) return `‹app›${path}`;
  if (/^(?:localhost|127\.0\.0\.1)$/u.test(url.hostname)) return `‹local›${path}`;
  return /^https?:$/u.test(url.protocol) && SERVICES.test(url.hostname) ? url.hostname : '‹link›';
}

const EMAIL = /[^\s@<>"'(),:;[\]]{1,80}@[^\s@<>"'(),:;[\]]{1,80}\.\p{L}{2,}/gu;
const NAMED_SECRET =
  /((?:api[-_ ]?key|token|secret|password|passwd|authorization|cookie|session|bearer)\s{0,3}[=: ]\s{0,3}(?:bearer\s{1,3})?)[^\s,;)}]{4,}/giu;
const SECRET =
  /\b(?:sk|pk|rk|sess|xox[a-z]|gh[pousr]|github_pat|ya29)[-_.][-\w.]{6,}|\bAIza[-\w]{10,}|\beyJ[-\w]{8,}(?:\.[-\w]+)*|\b\d\/[-\w]{8,}|\b[A-Z0-9]{4}-[A-Z0-9]{4}\b|\b\d{6,}\b/gu;
const LONG_CODE = /\b[-\w]{28,200}\b/gu;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;
/** To the end of the line: a name can have anything in it. */
const ANY_PATH =
  /(?:‹(?:app|data)›|~|(?<![\p{L}\p{N}_‹›<:/.])(?:[A-Za-z]:|\\\\)?)[\\/](?![\s/]).*$/gu;
/** Words with letters that are not of the English alphabet: titles, names, notes. */
const OTHER_SCRIPT = /[^\s‹›]*(?![‹›…’‘“”–—·→])[^\p{ASCII}\s][^\s‹›]*/gu;
