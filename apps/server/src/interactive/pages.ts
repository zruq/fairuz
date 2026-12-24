import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  PAGE_MESSAGE_MARK,
  INTERACTIVE_PATH,
  PAGE_REPORT_MAX_CHARS,
  PAGE_SAVED_MAX_CHARS,
  type ShowPageInput,
} from '@fairuz/contracts';
import { fontsScript, KIT_CSS, KIT_FONTS, kitScript } from './kit.ts';

/** What is on the shelf for pages, by the names they use. Nothing else can be loaded. */
const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

const required = createRequire(import.meta.url);
/** The packages only export their main file, and the others lie beside it. */
const besideMain = (name: string, file: string) => join(dirname(required.resolve(name)), file);

const fontData = async (file: string) => (await readFile(file)).toString('base64');

let kitFontsMade: Promise<string> | undefined;

function kitFonts(): Promise<string> {
  kitFontsMade ??= Promise.all(
    KIT_FONTS.map(async ({ file, ...font }) => ({
      ...font,
      data: await fontData(required.resolve(file)),
    })),
  ).then(fontsScript);
  return kitFontsMade;
}

let katexLookMade: Promise<string> | undefined;

/** The styles and fonts of KaTeX, there at once for the same reason as those of the kit. */
function katexLook(): Promise<string> {
  katexLookMade ??= (async () => {
    const styles = await readFile(besideMain('katex', 'katex.min.css'), 'utf8');
    const FACE = /@font-face\{[^}]*\}/g;
    const fonts = await Promise.all(
      (styles.match(FACE) ?? []).map(async (face) => {
        const read = (name: string) =>
          new RegExp(`${name}:([^;}]+)`).exec(face)?.[1]?.replaceAll('"', '') ?? '';
        const [, file = ''] = /url\(fonts\/([\w-]+\.woff2)\)/.exec(face) ?? [];
        return {
          family: read('font-family'),
          how: { style: read('font-style'), weight: read('font-weight') },
          data: await fontData(besideMain('katex', `fonts/${file}`)),
        };
      }),
    );
    const rules = JSON.stringify(styles.replace(FACE, ''));
    return `${fontsScript(fonts)}\ndocument.head.append(Object.assign(document.createElement('style'), { textContent: ${rules} }));`;
  })();
  return katexLookMade;
}

/**
 * What an activity can load. A new library also goes into `electron-builder.yml`, or it is only there in
 * `pnpm dev`. None is taken away: activities that people have saved use them.
 */
const SHELF: Readonly<Record<string, { type: string; read: () => Promise<string | Buffer> }>> = {
  'kit.css': { type: CSS, read: () => Promise.resolve(KIT_CSS) },
  'kit.js': {
    type: JS,
    read: async () => {
      const kit = kitScript({
        mark: PAGE_MESSAGE_MARK,
        maxSaved: PAGE_SAVED_MAX_CHARS,
        maxText: PAGE_REPORT_MAX_CHARS,
      });
      return `${await kitFonts()}\n${kit}`;
    },
  },
  'd3.js': { type: JS, read: () => readFile(besideMain('d3', 'd3.min.js')) },
  // With what finds formulas in the page, the styles and the fonts: one line to have formulas.
  'katex.js': {
    type: JS,
    read: async () => {
      const [katex, autoRender, look] = await Promise.all([
        readFile(besideMain('katex', 'katex.min.js'), 'utf8'),
        readFile(besideMain('katex', 'contrib/auto-render.min.js'), 'utf8'),
        katexLook(),
      ]);
      return `${katex}\n${autoRender}\n${look}`;
    },
  },
};

export interface ServedFile {
  type: string;
  bytes: Buffer;
  headers: Record<string, string>;
}

/** Only for the `lang` and `dir` that go into the page. */
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** Many more than can be open. A page is asked for right after it was handed over, and once. */
const MOST_PAGES = 60;

/**
 * Serves interactive pages to the frame they are shown in and to the window they are tried in.
 * The window hands a page over and gets an address for it: a frame made from the page
 * itself would be in the process of the window, and could hold it up. The address can't be guessed
 * and is itself the permission, since the frame must not have the session token. Whoever has it can
 * read this page and the shelf, until the server stops or many others have come.
 */
export class InteractivePages {
  readonly #pages = new Map<string, ShowPageInput>();

  /** Where the page is from now on, and what it can load beside it. */
  add(page: ShowPageInput): string {
    const [oldest] = this.#pages.keys();
    if (oldest !== undefined && this.#pages.size >= MOST_PAGES) this.#pages.delete(oldest);
    const id = randomBytes(24).toString('base64url');
    this.#pages.set(id, page);
    return `${INTERACTIVE_PATH}${id}/page`;
  }

  /** What is at an address below `INTERACTIVE_PATH`, or null. `origin`: where the server is reached. */
  async serve(url: URL, origin: string): Promise<ServedFile | null> {
    const [id = '', which = '', name = '', ...rest] = url.pathname
      .slice(INTERACTIVE_PATH.length)
      .split('/');
    const shown = this.#pages.get(id);
    if (!shown || rest.length > 0) return null;
    if (which === 'shelf') return shelfFile(name);
    if (which !== 'page' || name) return null;
    return {
      type: 'text/html; charset=utf-8',
      bytes: Buffer.from(pageDocument(shown, url.searchParams)),
      headers: {
        'content-security-policy': pagePolicy(`${origin}${INTERACTIVE_PATH}${id}/shelf/`),
        // No connection of any kind but to this server, also those that no policy covers: looking up
        // a name, WebRTC, another address. In Chromium since 2026, and in Electron 45 without a flag.
        'connection-allowlist': '(response-origin)',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      },
    };
  }
}

async function shelfFile(name: string): Promise<ServedFile | null> {
  const known = Object.hasOwn(SHELF, name) ? SHELF[name] : undefined;
  const content = await known?.read().catch(() => null);
  if (!known || !content) return null;
  return {
    type: known.type,
    bytes: Buffer.from(content),
    headers: {
      // The page has no origin of its own.
      'access-control-allow-origin': '*',
      'cache-control': 'private, max-age=86400',
    },
  };
}

/**
 * What the page may do: run its own code, and load what is on the shelf. `sandbox` also holds when
 * the address is opened without the frame. Forms are let through because the browser would not tell
 * the page of a submitted one otherwise; `form-action` keeps them from going anywhere. What no
 * policy covers, `connection-allowlist` does (below), and after it the desktop shell.
 */
export function pagePolicy(shelf: string): string {
  return [
    'sandbox allow-scripts allow-forms',
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' ${shelf}`,
    `style-src 'unsafe-inline' ${shelf}`,
    `font-src ${shelf} data:`,
    'img-src data: blob:',
    'media-src data: blob:',
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
}

const asText = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Inside a script, where `</script>` would end it. */
const asScript = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The page in a document that has the kit. A page that is a whole document itself works as well. */
export function pageDocument({ title, page, saved }: ShowPageInput, look: URLSearchParams): string {
  const lang = look.get('lang') ?? '';
  const html = `<html lang="${LANGUAGE.test(lang) ? lang : 'en'}" dir="${look.get('dir') === 'rtl' ? 'rtl' : 'ltr'}" data-theme="${look.get('theme') === 'dark' ? 'dark' : 'light'}">`;
  // All on the first line, so that the lines in errors are those of the page.
  const before = [
    '<!doctype html>',
    html,
    '<head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${asText(title.replace(/\s+/g, ' '))}</title>`,
    // Nothing is shown before all of it is there: half a page, and then the rest, would jump.
    // There is no such element, so it waits for the end.
    '<link rel="expect" href="#the-end" blocking="render">',
    '<link rel="stylesheet" href="shelf/kit.css">',
    `<script>window.__fairuzStart = ${asScript({ saved })};</script>`,
    '<script src="shelf/kit.js"></script>',
    '</head><body>',
  ];
  return `${before.join('')}${page.replace(/^\s*<!doctype[^>]*>/i, '')}\n</body></html>`;
}
