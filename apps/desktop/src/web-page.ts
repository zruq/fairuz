import type { ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type WebPageReply,
  type WebPageRequest,
  WebPageRequestSchema,
  type WebPageResult,
} from '@fairuz/contracts';
import { app, BrowserWindow, type Session, session } from 'electron';
import { guardOf } from './nearby-address.ts';
import {
  noteFormulas,
  type PageSnapshot,
  type SnapshotLimits,
  snapshotPage,
  FORMULA_ATTRIBUTE,
  MARKER_ATTRIBUTE,
} from './page-snapshot.ts';

/** A site that takes longer than this to begin is not coming. */
const START_MS = 30_000;
/** After that, a page that never stops loading is taken as it is. */
const LOADING_MS = 20_000;
/** Scripts that write the page come after it has loaded, and are done when it asks for no more. */
const QUIET_MS = 700;
const SETTLING_MS = 8000;
const SNAPSHOT_MS = 45_000;
const LIMITS: SnapshotLimits = { scrollMs: 6000, picturesMs: 6000 };

const MAX_PICTURES = 400;
const MAX_PICTURE_BYTES = 30 * 1024 * 1024;
const MAX_ALL_PICTURES_BYTES = 200 * 1024 * 1024;
const PICTURES_MS = 45_000;
const PICTURES_AT_ONCE = 6;

const MAX_FILE_BYTES = 1024 ** 3;
/** A download that brings nothing for this long is given up. */
const STALLED_MS = 45_000;

/** A laptop's: on a phone's, many sites leave things out. */
const SCREEN = { width: 1280, height: 1000 };

/** How long after a page fails to load a download can still begin in its place. */
const DOWNLOAD_AFTER_MS = 1000;

/** Its own room for scripts, apart from those of the page. */
const OWN_WORLD = 1000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withinTime<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took too long`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A function to run in a page, as text. */
function call<Args extends unknown[]>(run: (...args: Args) => unknown, ...args: Args): string {
  return `(${run.toString()})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
}

/** The answer to a page that is not there. */
class NoPage extends Error {
  readonly result: WebPageResult;

  constructor(problem: Extract<WebPageResult, { kind: 'failed' }>['problem'], reason: string) {
    super(reason);
    this.result = { kind: 'failed', problem, reason };
  }
}

function problemOf(status: number): NoPage | null {
  if (status < 400) return null;
  const reason = `The site answered ${status}`;
  if (status === 404 || status === 410) return new NoPage('missing', reason);
  return new NoPage(status >= 500 && status !== 503 ? 'unreachable' : 'refused', reason);
}

/** Counts what a page is still waiting for, and keeps it away from the learner's own network. */
function watchRequests(own: Session, address: string): { pending: Set<number> } {
  const pending = new Set<number>();
  const isAllowed = guardOf(address, {
    resolve: async (host) =>
      (await own.resolveHost(host)).endpoints.map((endpoint) => endpoint.address),
    usesProxy: async (url) => (await own.resolveProxy(url)) !== 'DIRECT',
  });
  own.webRequest.onBeforeRequest(({ id, url }, answer) => {
    pending.add(id);
    void isAllowed(url).then(
      (allowed) => answer({ cancel: !allowed }),
      () => answer({ cancel: true }),
    );
  });
  own.webRequest.onCompleted(({ id }) => pending.delete(id));
  own.webRequest.onErrorOccurred(({ id }) => pending.delete(id));
  // What is not a page is downloaded instead of shown, so that it can be added as the file it is.
  own.webRequest.onHeadersReceived(({ resourceType, responseHeaders = {}, statusCode }, answer) => {
    const named = (name: string) =>
      Object.entries(responseHeaders).find(([key]) => key.toLowerCase() === name)?.[1][0] ?? '';
    const type = named('content-type');
    const isPage = !type || /^(?:text\/html|application\/xhtml\+xml)\b/i.test(type);
    if (resourceType !== 'mainFrame' || isPage || statusCode !== 200) return answer({});
    const given = named('content-disposition');
    if (/^attachment/i.test(given)) return answer({});
    const others = Object.entries(responseHeaders).filter(
      ([key]) => key.toLowerCase() !== 'content-disposition',
    );
    const name = given.replace(/^[^;]*/, '');
    return answer({
      responseHeaders: {
        ...Object.fromEntries(others),
        'content-disposition': [`attachment${name}`],
      },
    });
  });
  return { pending };
}

/** The file that a link leads to instead of a page. `file` settles only when there is one. */
function fileInstead(own: Session, folder: string, isPage: () => boolean) {
  const found = { isComing: false };
  const file = new Promise<WebPageResult>((resolve, reject) => {
    own.on('will-download', (event, item) => {
      if (isPage() || found.isComing) return event.preventDefault();
      found.isComing = true;
      const tooBig = () => Math.max(item.getTotalBytes(), item.getReceivedBytes()) > MAX_FILE_BYTES;
      if (tooBig()) {
        event.preventDefault();
        return reject(new Error('The file is too big'));
      }
      item.setSavePath(join(folder, 'file'));
      let timer = setTimeout(() => item.cancel(), STALLED_MS);
      item.on('updated', () => {
        clearTimeout(timer);
        timer = setTimeout(() => item.cancel(), STALLED_MS);
        if (tooBig()) item.cancel();
      });
      item.once('done', (_event, state) => {
        clearTimeout(timer);
        if (state !== 'completed') return reject(new Error(`The download was ${state}`));
        return resolve({
          kind: 'file',
          address: item.getURL(),
          name: 'file',
          fileName: item.getFilename(),
          type: item.getMimeType(),
        });
      });
    });
  });
  file.catch(() => {});
  return { found, file };
}

/** The page's pictures, as files in the folder. One that does not come is left out. */
async function savePictures(
  own: Session,
  folder: string,
  { address, pictures }: PageSnapshot,
): Promise<Extract<WebPageResult, { kind: 'page' }>['pictures']> {
  const saved: Extract<WebPageResult, { kind: 'page' }>['pictures'] = {};
  const queue = pictures.slice(0, MAX_PICTURES).entries();
  const signal = AbortSignal.timeout(PICTURES_MS);
  let room = MAX_ALL_PICTURES_BYTES;
  const work = async () => {
    for (const [index, url] of queue) {
      try {
        // The page has just shown it, so it is at hand.
        const response = await own.fetch(url, {
          // As browsers do: another site hears which site the picture is on, not which page.
          headers: { referer: `${new URL(address).origin}/` },
          cache: 'force-cache',
          signal,
        });
        const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
        if (!response.ok || !type.startsWith('image/')) continue;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > MAX_PICTURE_BYTES || bytes.length > room) continue;
        room -= bytes.length;
        const name = `p${index}`;
        await writeFile(join(folder, name), bytes);
        saved[url] = { name, type };
      } catch {
        if (signal.aborted) return;
      }
    }
  };
  await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, work));
  return saved;
}

/** Opens a page out of sight, as the learner's browser would for someone who is not signed in. */
async function openPage({ id, folder, address }: WebPageRequest): Promise<WebPageResult> {
  // Not kept: a name without `persist:` lives in memory, so no site knows the learner by it.
  const own = session.fromPartition(`page-${id}`, { cache: true });
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  // An ordinary browser: sites have no business knowing who uses Fairuz.
  const agent = own
    .getUserAgent()
    .replace(/ (?!(?:AppleWebKit|Chrome|Safari)\/)[^\s/(]+(?:\/[^\s/(]+)*\/[\d.]+/g, '');
  own.setUserAgent(agent, app.getPreferredSystemLanguages().join(','));
  const { pending } = watchRequests(own, address);

  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      session: own,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      disableDialogs: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  const { webContents } = window;
  webContents.setAudioMuted(true);
  webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // “Leave this page?” is for someone who sees it. It would keep Fairuz from closing.
  webContents.on('will-prevent-unload', (event) => event.preventDefault());

  let status: number | null = null;
  webContents.on('did-navigate', (_event, _url, code) => {
    status = code;
    // A window that nobody sees can be of any size, and pages are laid out to fit it.
    webContents.enableDeviceEmulation({
      screenPosition: 'desktop',
      screenSize: SCREEN,
      viewSize: SCREEN,
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: 1,
      scale: 1,
    });
  });
  const crashed = new Promise<never>((_, reject) => {
    webContents.once('render-process-gone', (_event, { reason }) =>
      reject(new Error(`The page stopped: ${reason}`)),
    );
  });
  crashed.catch(() => {});
  const { found, file } = fileInstead(own, folder, () => status !== null);

  const settle = async (): Promise<void> => {
    const failures: Array<{ reason: string; at: number }> = [];
    void webContents.loadURL(address).catch((err: unknown) => {
      failures.push({ reason: String(err), at: Date.now() });
    });
    const start = Date.now();
    while (status === null) {
      if (Date.now() - start > START_MS) throw new NoPage('unreachable', 'No answer');
      await wait(50);
      // A file ends the loading of the page too. The download says how that goes.
      if (found.isComing) return wait(MAX_WAIT_FOR_FILE_MS);
      // For a file that comes at the same moment as the end of the loading.
      const [failure] = failures;
      if (failure && Date.now() - failure.at > DOWNLOAD_AFTER_MS) {
        throw new NoPage('unreachable', failure.reason);
      }
    }
    const loadedBy = Date.now() + LOADING_MS;
    while (webContents.isLoadingMainFrame() && Date.now() < loadedBy) await wait(50);
    const settledBy = Date.now() + SETTLING_MS;
    let quietSince = Date.now();
    while (Date.now() < settledBy && Date.now() - quietSince < QUIET_MS) {
      await wait(50);
      if (pending.size > 0 || webContents.isLoadingMainFrame()) quietSince = Date.now();
    }
  };

  const read = async (): Promise<WebPageResult> => {
    await settle();
    const problem = problemOf(status ?? 0);
    if (problem) throw problem;
    await withinTime(
      webContents.executeJavaScript(call(noteFormulas, FORMULA_ATTRIBUTE)),
      2000,
      'The page',
    ).catch(() => {});
    const code = call(snapshotPage, LIMITS, FORMULA_ATTRIBUTE, MARKER_ATTRIBUTE);
    const snapshot = await withinTime(
      webContents.executeJavaScriptInIsolatedWorld(OWN_WORLD, [{ code }]) as Promise<PageSnapshot>,
      SNAPSHOT_MS,
      'The page',
    );
    const pictures = await savePictures(own, folder, snapshot);
    await writeFile(join(folder, 'page.html'), snapshot.html);
    const { address: found, title } = snapshot;
    return { kind: 'page', address: found, title, html: 'page.html', pictures };
  };

  try {
    return await Promise.race([read(), file, crashed]);
  } catch (err) {
    return err instanceof NoPage
      ? err.result
      : { kind: 'failed', problem: 'unreachable', reason: String(err) };
  } finally {
    window.destroy();
    await own.clearData().catch(() => {});
  }
}

/** The longest a file that a link led to is waited for; `fileInstead` ends sooner when it stalls. */
const MAX_WAIT_FOR_FILE_MS = 60 * 60_000;

/** Opens web pages for the local server, one at a time. */
export function serveWebPages(server: ChildProcess): void {
  let last: Promise<unknown> = Promise.resolve();
  server.on('message', (message) => {
    const request = WebPageRequestSchema.safeParse(message);
    if (!request.success) return;
    last = last
      .then(() => openPage(request.data))
      .then((result) => {
        const reply: WebPageReply = { kind: 'web_page.reply', id: request.data.id, result };
        if (server.connected) server.send(reply, () => {});
      })
      .catch((err: unknown) => console.error('[fairuz] web page not opened:', err));
  });
}
