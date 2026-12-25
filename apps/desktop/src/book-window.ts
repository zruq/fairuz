import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type LaidOutFiles, PRINT_SCHEME } from '@fairuz/contracts';
import { BrowserWindow, type Session, session, type WebContents } from 'electron';
import { addressIn, fileAt } from './print-files.ts';

/** The longest chapters take a few seconds; one that takes this long never ends. */
const SOURCE_TIMEOUT_MS = 30_000;

/** Nothing but the book's own files: no scripts, no frames, no address anywhere else. */
const CONTENT_POLICY = [
  "default-src 'none'",
  `img-src ${PRINT_SCHEME}: data:`,
  `font-src ${PRINT_SCHEME}: data:`,
  `style-src ${PRINT_SCHEME}: 'unsafe-inline'`,
].join('; ');

/** The page of our own that a chapter is laid out in: it shows that file, and nothing else. */
const FRAME = 'frame';
const FRAME_POLICY = `default-src 'none'; frame-src ${PRINT_SCHEME}:; style-src 'unsafe-inline'`;
const framePage = (address: string) => `<!doctype html><style>
html, body { margin: 0; background: #fff; overflow: hidden; }
#chapter { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
iframe { display: block; border: 0; transform-origin: 0 0; }
</style><div id="chapter"><iframe src="${address}"></iframe></div>`;

/** Scripts of ours run apart from the page, in a world of this number. */
const OWN_WORLD = 1000;

function withinTime<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took too long`)), SOURCE_TIMEOUT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Sessions that no window uses now. Electron keeps each for as long as it runs, so they are used
 * again. Nothing stays in one: a book runs no script, and no two have the same address.
 */
const free: Session[] = [];
let made = 0;

function takeSession(): Session {
  const known = free.pop();
  if (known) return known;
  // Not kept: a name without `persist:` lives in memory.
  const own = session.fromPartition(`book-${++made}`, { cache: false });
  own.webRequest.onBeforeRequest(({ url }, answer) =>
    answer({ cancel: !url.startsWith(`${PRINT_SCHEME}:`) && !url.startsWith('data:') }),
  );
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  return own;
}

export interface BookWindow {
  window: BrowserWindow;
  /** Opens one of the files, and does something with it once all of it is there. */
  at: <T>(source: string, work: (contents: WebContents) => Promise<T>) => Promise<T>;
  /** The same, with the file in a frame, which can have another size and scale than the window. */
  inFrame: <T>(source: string, work: (contents: WebContents) => Promise<T>) => Promise<T>;
  /** Calls a function in the page. Neither it nor one it is given uses anything from outside. */
  call: <A extends unknown[], T>(run: (...args: A) => T, ...args: A) => Promise<Awaited<T>>;
}

const inPage = (value: unknown): string =>
  typeof value === 'function' ? `(${value.toString()})` : JSON.stringify(value);

/**
 * A window nobody sees, for the HTML of a stranger's book: it runs no scripts of the book's and
 * reaches nothing but the files it is given. `isPainted`: it is laid out as if it were shown, and
 * can be taken as a picture.
 */
export async function withBookWindow<T>(
  { id, folder, files }: LaidOutFiles,
  { isPainted = false, withPictures = true }: { isPainted?: boolean; withPictures?: boolean },
  use: (book: BookWindow) => Promise<T>,
): Promise<T> {
  const own = takeSession();
  /** What our own page shows in its frame. Only that page may have one: a book gets no such policy. */
  let framed: string | null = null;
  own.protocol.handle(PRINT_SCHEME, async ({ url }) => {
    if (framed !== null && url === addressIn(id, FRAME)) {
      return new Response(framePage(addressIn(id, framed)), {
        headers: { 'content-type': 'text/html', 'content-security-policy': FRAME_POLICY },
      });
    }
    const file = fileAt(files, url);
    if (!file || (!withPictures && file.type.startsWith('image/'))) {
      return new Response(null, { status: 404 });
    }
    return new Response(await readFile(join(folder, file.name)), {
      headers: { 'content-type': file.type, 'content-security-policy': CONTENT_POLICY },
    });
  });

  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      session: own,
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // A window that is only not shown is never drawn, and may be a single pixel wide.
      offscreen: isPainted,
    },
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const crashed = new Promise<never>((_, reject) => {
    webContents.once('render-process-gone', (_event, { reason }) =>
      reject(new Error(`The window of a book stopped: ${reason}`)),
    );
  });
  crashed.catch(() => {});
  const open = <T>(path: string, source: string, work: (contents: WebContents) => Promise<T>) => {
    const opened = webContents.loadURL(addressIn(id, path)).then(() => work(webContents));
    return withinTime(Promise.race([opened, crashed]), source);
  };
  try {
    return await use({
      window,
      at: (source, work) => open(source, source, work),
      inFrame: (source, work) => {
        framed = source;
        return open(FRAME, source, work);
      },
      call: (run, ...args) => {
        const code = `(${run.toString()})(${args.map(inPage).join(', ')})`;
        return webContents.executeJavaScriptInIsolatedWorld(OWN_WORLD, [{ code }]);
      },
    });
  } finally {
    window.destroy();
    own.protocol.unhandle(PRINT_SCHEME);
    free.push(own);
  }
}
