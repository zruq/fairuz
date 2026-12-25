import type { ChildProcess } from 'node:child_process';
import {
  PageLocatedSchema,
  PageMeasuredSchema,
  PageMovedSchema,
  PageSetSchema,
  PageToldSchema,
  type PageStep,
  type PageTryReply,
  type PageTryRequest,
  PageTryRequestSchema,
  PageTryStopSchema,
  type PageTryResult,
} from '@fairuz/contracts';
import { app, BrowserWindow, session, type WebContents } from 'electron';
import { ConsoleWatch, endPage, MOST_MEMORY_KB } from './interactive-frames.ts';
import { findMoved, locate, measurePage, readTold, setValue } from './interactive-try-page.ts';

/** For the page to load, and for one step or question to it. One that takes longer is stuck. */
const LOAD_MS = 8000;
const ANSWER_MS = 3000;
const PICTURE_MS = 4000;
/** For all of it, whatever the steps wait for. */
const ALL_MS = 45_000;
/** After the page has loaded, and after each step, for what comes of it to happen. */
const SETTLE_MS = 350;
const STEP_SETTLE_MS = 120;
const DRAG_MOVES = 12;
const HEIGHT = 820;
const MAX_ERRORS = 30;
const MAX_ERROR_CHARS = 2000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class Stuck extends Error {}

function withinTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Stuck('The page stopped answering. Is there a loop that never ends?')),
      ms,
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A function to run in the page, as text. */
const call = <Args extends unknown[]>(run: (...args: Args) => unknown, ...args: Args): string =>
  `(${run.toString()})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;

/** Its own room for scripts, where nothing the page has changed can get at them. */
const OWN_WORLD = 1000;

/** Asks something of the page, which may be stuck or gone. */
const ask = async <T>(
  contents: WebContents,
  Answer: { parse: (answer: unknown) => T },
  code: string,
): Promise<T> =>
  Answer.parse(
    await withinTime(
      contents.executeJavaScriptInIsolatedWorld(OWN_WORLD, [{ code }]) as Promise<unknown>,
      ANSWER_MS,
    ),
  );

async function find(contents: WebContents, target: string): Promise<{ x: number; y: number }> {
  const found = await ask(contents, PageLocatedSchema, call(locate, target));
  if ('problem' in found) throw new Error(found.problem);
  return found;
}

/** Real presses of a mouse and keys, so that what the page does about them is what it would do. */
async function perform(contents: WebContents, step: PageStep): Promise<void> {
  const press = async (at: { x: number; y: number }) => {
    contents.sendInputEvent({ type: 'mouseMove', ...at });
    contents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...at });
    contents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...at });
    await wait(30);
  };
  switch (step.do) {
    case 'click':
      return press(await find(contents, step.on));
    case 'type':
      if (step.on) await press(await find(contents, step.on));
      return contents.insertText(step.text);
    case 'press': {
      const { key } = step;
      contents.sendInputEvent({ type: 'keyDown', keyCode: key });
      const char = key === 'Enter' ? '\r' : key === 'Space' || key.length === 1 ? key : null;
      if (char) contents.sendInputEvent({ type: 'char', keyCode: char === 'Space' ? ' ' : char });
      contents.sendInputEvent({ type: 'keyUp', keyCode: key });
      return;
    }
    case 'drag': {
      const from = await find(contents, step.on);
      const to = step.to
        ? await find(contents, step.to)
        : { x: from.x + step.byX, y: from.y + step.byY };
      contents.sendInputEvent({ type: 'mouseMove', ...from });
      contents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...from });
      for (let i = 1; i <= DRAG_MOVES; i++) {
        const at = {
          x: Math.round(from.x + ((to.x - from.x) * i) / DRAG_MOVES),
          y: Math.round(from.y + ((to.y - from.y) * i) / DRAG_MOVES),
        };
        contents.sendInputEvent({ type: 'mouseMove', button: 'left', ...at });
        await wait(16);
      }
      contents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...to });
      return;
    }
    case 'set': {
      const problem = await ask(contents, PageSetSchema, call(setValue, step.on, step.value));
      if (problem) throw new Error(problem);
      return;
    }
    case 'wait':
      return wait(step.ms);
  }
}

async function takePicture(contents: WebContents): Promise<string> {
  const image = await withinTime(contents.capturePage(), PICTURE_MS);
  if (image.isEmpty()) throw new Error('The picture is empty');
  return image.toPNG().toString('base64');
}

/** An error as the tutor gets it. A line of the kit would only lead it astray in its own page. */
export const errorOf = (
  { message, lineNumber, sourceId }: { message: string; lineNumber: number; sourceId: string },
  address: string,
): string => (sourceId === address ? `${message} (line ${lineNumber})` : message);

/** Opens an interactive page out of sight, uses it, and says what came of it. */
async function tryPage(
  { id, address, steps, width }: PageTryRequest,
  signal: AbortSignal,
): Promise<PageTryResult> {
  // Not kept: a name without `persist:` lives in memory.
  const own = session.fromPartition(`app-${id}`, { cache: false });
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  // Its policy says the same; here nothing the page does can get around it.
  const ownFiles = new URL('.', address).href;
  own.webRequest.onBeforeRequest(({ url }, answer) =>
    answer({ cancel: !url.startsWith(ownFiles) && !/^(?:data|blob):/.test(url) }),
  );

  const window = new BrowserWindow({
    show: false,
    width,
    height: HEIGHT,
    useContentSize: true,
    webPreferences: {
      session: own,
      // A window that is only hidden stops drawing after its first picture, and waits for ever for
      // the next (Electron 45.8.2 on Wayland, 2026-12-24).
      offscreen: true,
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
  webContents.on('will-prevent-unload', (event) => event.preventDefault());

  const errors: string[] = [];
  const addError = (text: string) => {
    const error = text.slice(0, MAX_ERROR_CHARS);
    if (errors.length < MAX_ERRORS && !errors.includes(error)) errors.push(error);
  };
  const logs = new ConsoleWatch();
  const isOver = new AbortController();
  const gone = new Promise<never>((_, reject) => {
    let isFlooded = false;
    webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
      if (isFlooded) return;
      isFlooded = logs.isFlooded();
      if (isFlooded) {
        reject(new Stuck('The page writes to the console without end. Is there a loop?'));
        // Now, and not with the window: until then every line holds up the main process.
        endPage(webContents.getOSProcessId(), 'filled the console while it was tried');
      } else if (level === 'error') {
        addError(errorOf({ message, lineNumber, sourceId }, address));
      }
    });
    webContents.once('render-process-gone', (_event, { reason }) =>
      reject(new Stuck(`The page crashed: ${reason}`)),
    );
    const memory = setInterval(() => {
      const pid = webContents.isDestroyed() ? 0 : webContents.getOSProcessId();
      const used = app.getAppMetrics().find((m) => m.pid === pid)?.memory.workingSetSize ?? 0;
      if (used > MOST_MEMORY_KB) reject(new Stuck('The page filled up the memory.'));
    }, 250);
    const late = setTimeout(() => reject(new Stuck('Trying it took too long.')), ALL_MS);
    signal.addEventListener('abort', () => reject(new Stuck('Stopped.')), { once: true });
    isOver.signal.addEventListener('abort', () => {
      clearInterval(memory);
      clearTimeout(late);
    });
  });
  gone.catch(() => {});

  const result: PageTryResult = {
    errors,
    stoppedAt: null,
    text: '',
    tried: null,
    saved: null,
    done: false,
    isTooWide: false,
    moved: [],
    picture: null,
  };
  const use = async () => {
    await withinTime(webContents.loadURL(address), LOAD_MS);
    // From here on it stays where it is. What the server sends with the page stops most ways out
    // before the first of these hears of them, and leaves an empty page behind.
    const isLeaving = () =>
      addError('The page tried to go to another address, which it cannot do, and was gone then.');
    webContents.on('will-frame-navigate', (event) => {
      event.preventDefault();
      isLeaving();
    });
    webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) isLeaving();
    });
    await wait(SETTLE_MS);
    const lookWhatMoved = async (step: number) => {
      const what = await ask(webContents, PageMovedSchema, call(findMoved));
      if (what.length > 0) result.moved.push({ step, what });
    };
    if (steps.length > 0) await lookWhatMoved(0);
    for (const [index, step] of steps.entries()) {
      try {
        await perform(webContents, step);
        await wait(STEP_SETTLE_MS);
        await lookWhatMoved(index + 1);
      } catch (err) {
        if (err instanceof Stuck) throw err;
        const reason = err instanceof Error ? err.message : String(err);
        result.stoppedAt = { step: index + 1, reason };
        break;
      }
    }
    await wait(SETTLE_MS);
    // What only comes a moment after the last step.
    if (steps.length > 0 && !result.stoppedAt) await lookWhatMoved(steps.length);
    const { text, isTooWide } = await ask(webContents, PageMeasuredSchema, call(measurePage));
    const told = webContents.executeJavaScript(call(readTold)) as Promise<unknown>;
    const { tried, saved, done } = PageToldSchema.parse(
      await withinTime(told, ANSWER_MS).catch(() => null),
    );
    Object.assign(result, { text, isTooWide, tried, saved, done });
    // Everything else is known by now, and a try without a picture is still worth having.
    result.picture = await takePicture(webContents).catch((err: unknown) => {
      console.warn('[fairuz] no picture of an interactive page:', err);
      return null;
    });
  };

  try {
    await Promise.race([use(), gone]);
  } catch (err) {
    addError(err instanceof Error ? err.message : String(err));
  } finally {
    isOver.abort();
    window.destroy();
    await own.clearData().catch(() => {});
  }
  return result;
}

const failed = (err: unknown): PageTryResult => ({
  errors: [`It could not be tried: ${err instanceof Error ? err.message : String(err)}`],
  stoppedAt: null,
  text: '',
  tried: null,
  saved: null,
  done: false,
  isTooWide: false,
  moved: [],
  picture: null,
});

/**
 * Tries interactive pages for the local server, one at a time. It waits for each, so each gets an
 * answer, also one that is not wanted any more.
 */
export function servePageTries(
  server: Pick<ChildProcess, 'on' | 'send' | 'connected'>,
  tryIt = tryPage,
): void {
  let last: Promise<unknown> = Promise.resolve();
  const stops = new Map<string, AbortController>();
  server.on('message', (message) => {
    const stopped = PageTryStopSchema.safeParse(message);
    if (stopped.success) stops.get(stopped.data.id)?.abort();
    const request = PageTryRequestSchema.safeParse(message);
    if (!request.success) return;
    const { id } = request.data;
    const stop = new AbortController();
    stops.set(id, stop);
    last = last
      .then(() => (stop.signal.aborted ? failed('Stopped.') : tryIt(request.data, stop.signal)))
      .catch((err: unknown) => {
        console.error('[fairuz] interactive page not tried:', err);
        return failed(err);
      })
      .then((result) => {
        stops.delete(id);
        const reply: PageTryReply = { kind: 'page_try.reply', id, result };
        if (server.connected) server.send(reply, () => {});
      });
  });
}
