import {
  INTERACTIVE_PATH,
  letterOf,
  type MousePress,
  type PassedShortcut,
} from '@fairuz/contracts';
import type { App, Session, WebContents, WebFrameMain } from 'electron';

/**
 * What the desktop shell does about the frames interactive pages are shown in. Their code was
 * written by a model. `sandbox` and what the server sends with the page lock it in; this is for what
 * those leave open, and for the day one of them fails.
 */

/** An address of an interactive page on the local server. */
export function isPageAddress(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname, pathname } = new URL(url);
  return protocol === 'http:' && hostname === '127.0.0.1' && pathname.startsWith(INTERACTIVE_PATH);
}

type Frame = Pick<WebFrameMain, 'frameTreeNodeId' | 'parent' | 'isDestroyed'>;

/**
 * The frames of a window that hold an interactive page. One is known by the frame it was opened in,
 * because it can change its own address, and can put frames of its own into itself.
 */
export class PageFrames {
  readonly #pages = new Map<number, string>();

  /** The page a frame belongs to, if any. */
  pageOf(frame: Frame | null | undefined): string | null {
    for (let at = frame; at; at = at.parent) {
      const pageId = this.#pages.get(at.frameTreeNodeId);
      if (pageId !== undefined) return pageId;
      // When its process has ended, only the number of a frame can still be read.
      if (at.isDestroyed()) return null;
    }
    return null;
  }

  /**
   * Whether a frame may show an address. One with an interactive page never shows anything else, and
   * neither does a frame inside it: what the page knows could go out in an address. Loading itself
   * again is no way out, but nothing needs it either.
   */
  mayShow({ frame, url }: { frame: Frame | null; url: string }): boolean {
    if (this.pageOf(frame) !== null) return false;
    if (isPageAddress(url)) {
      // Never as the window itself.
      if (!frame?.parent) return false;
      const [pageId = ''] = new URL(url).pathname.slice(INTERACTIVE_PATH.length).split('/');
      this.#pages.set(frame.frameTreeNodeId, pageId);
    }
    return true;
  }
}

/** The shortcuts that work wherever the focus is. A page needs none of them for itself. */
const SHORTCUT = /^(?:[bfkw,1-9]|tab|pageup|pagedown)$/;
const SHORTCUT_WITH_SHIFT = /^(?:[kft]|tab|pageup|pagedown)$/;

/** How often the shell looks whether a page took the keyboard without a key being pressed. */
const FOCUS_CHECK_MS = 250;

/** What goes wrong in a timer of the main process opens a dialog that stops all of Fairuz. */
function every(ms: number, look: () => void): () => void {
  const timer = setInterval(() => {
    try {
      look();
    } catch (err) {
      console.warn('[fairuz] could not look after the interactive pages:', err);
    }
  }, ms);
  return () => clearInterval(timer);
}

/**
 * Refuses a page the keys while the learner is not in it. A page can take the focus by itself, and a
 * page that does so again and again keeps it without the window hearing of it; only here is it
 * known who would get a key. The window then hands the focus back, or closes the page. It is told of
 * every press of the mouse, since it hears of none in a page. After the window has loaded again,
 * the learner is in no page yet.
 */
export function guardKeys(
  contents: Pick<WebContents, 'focusedFrame' | 'isDestroyed' | 'on' | 'send' | 'getZoomFactor'>,
  frames: PageFrames,
  /** Where the window has its page on the screen, as `globalX` counts. */
  place: () => { x: number; y: number },
): { setIn: (pageId: string | null) => void; stop: () => void } {
  let isIn: string | null = null;
  const focusedPage = () => frames.pageOf(contents.focusedFrame);
  const refuse = (pageId: string) => contents.send('fairuz:page-refused', pageId);

  contents.on('before-input-event', (event, input) => {
    const pageId = focusedPage();
    if (pageId === null) {
      // Of what goes to the window itself, that hears; of what goes to another frame in it, not.
      const frame = contents.focusedFrame;
      if (isIn === null || !frame || frame.isDestroyed() || !frame.parent) return;
      isIn = null;
      contents.send('fairuz:page-left');
      return;
    }
    if (pageId !== isIn) {
      event.preventDefault();
      refuse(pageId);
      return;
    }
    const { type, key, code, control, meta, shift, alt } = input;
    if (type !== 'keyDown' || !(control || meta) || alt) return;
    if (!(shift ? SHORTCUT_WITH_SHIFT : SHORTCUT).test(letterOf({ key, code }))) return;
    event.preventDefault();
    const shortcut: PassedShortcut = {
      key,
      code,
      ctrlKey: control,
      metaKey: meta,
      shiftKey: shift,
    };
    contents.send('fairuz:page-shortcut', pageId, shortcut);
  });
  contents.on('before-mouse-event', (_event, { type, x, y, globalX, globalY }) => {
    if (type !== 'mouseDown' && type !== 'mouseUp') return;
    const zoom = contents.getZoomFactor();
    const { x: windowX, y: windowY } = place();
    const left = ((globalX ?? Number.NaN) - x - windowX) / zoom;
    const top = ((globalY ?? Number.NaN) - y - windowY) / zoom;
    const press: MousePress = {
      left,
      top,
      x: x / zoom,
      y: y / zoom,
      isRelease: type === 'mouseUp',
    };
    // On the window itself, so in no page any more. Said here and not only by the window, which can
    // be busy: presses and keys come here one after the other.
    if (!press.isRelease && Math.abs(left) < 2 && Math.abs(top) < 2) isIn = null;
    contents.send('fairuz:mouse-pressed', press);
  });
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) isIn = null;
  });
  const stop = every(FOCUS_CHECK_MS, () => {
    if (contents.isDestroyed()) return;
    const pageId = focusedPage();
    if (pageId !== null && pageId !== isIn) refuse(pageId);
  });
  return {
    setIn: (pageId) => {
      isIn = pageId;
    },
    stop,
  };
}

/** Far more than a page needs, and far less than would slow the computer down. */
export const MOST_MEMORY_KB = 700 * 1024;
const MEMORY_CHECK_MS = 1000;

/** Which processes with a page in them hold too much. Never the one the window itself runs in. */
export function overfullPages<T extends Frame & Pick<WebFrameMain, 'osProcessId'>>(
  all: readonly T[],
  frames: PageFrames,
  windowProcessId: number,
  memoryOf: (processId: number) => number,
): number[] {
  const ids = new Set(
    all.flatMap((frame) =>
      frame.isDestroyed() || frames.pageOf(frame) === null ? [] : [frame.osProcessId],
    ),
  );
  ids.delete(windowProcessId);
  return [...ids].filter((id) => memoryOf(id) > MOST_MEMORY_KB);
}

/** One that writes something with every frame it draws sends 60; one in a loop, tens of thousands. */
const MOST_LOGS_A_SECOND = 3000;

/**
 * Notices a page that writes to its console without end. Each line of it comes to the main process,
 * which can do nothing else then: 5 seconds of it held all of Fairuz up for 2.6 at a time.
 */
export class ConsoleWatch {
  #since = 0;
  #count = 0;

  isFlooded(now = Date.now()): boolean {
    if (now - this.#since >= 1000) {
      this.#since = now;
      this.#count = 0;
    }
    return ++this.#count > MOST_LOGS_A_SECOND;
  }
}

/** Ends the process of a page. Number 0 is none, but would end Fairuz itself. */
export function endPage(processId: number, why: string): void {
  if (processId <= 0) return;
  console.warn(`[fairuz] an interactive page ${why} and was stopped`);
  try {
    process.kill(processId, 'SIGKILL');
  } catch {
    // Gone by itself.
  }
}

/**
 * Ends the process of a page that fills up the memory or the console. The window notices that the
 * page no longer answers and says so; Electron does not tell of a frame whose process is gone.
 */
export function watchPageProcesses(
  app: Pick<App, 'getAppMetrics'>,
  contents: WebContents,
  frames: PageFrames,
): () => void {
  const logs = new ConsoleWatch();
  /** What it wrote until then still comes. */
  let ended = 0;
  contents.on('console-message', ({ frame }) => {
    if (frames.pageOf(frame) === null || !logs.isFlooded() || frame.isDestroyed()) return;
    const { osProcessId } = frame;
    if (osProcessId === ended || osProcessId === contents.mainFrame.osProcessId) return;
    ended = osProcessId;
    endPage(osProcessId, 'filled the console');
  });
  return every(MEMORY_CHECK_MS, () => {
    if (contents.isDestroyed()) return;
    const { mainFrame } = contents;
    const all = mainFrame.framesInSubtree;
    if (!all.some((frame) => frames.pageOf(frame) !== null)) return;
    const metrics = new Map(app.getAppMetrics().map((m) => [m.pid, m.memory.workingSetSize]));
    const memoryOf = (pid: number) => metrics.get(pid) ?? 0;
    for (const id of overfullPages(all, frames, mainFrame.osProcessId, memoryOf)) {
      endPage(id, 'used too much memory');
    }
  });
}

/**
 * Closes everything but its own files to the interactive pages in a window, other programs on this
 * computer included. The rest of the window is left as it is.
 */
export function lockPagesIn(session: Pick<Session, 'webRequest'>, frames: PageFrames): void {
  session.webRequest.onBeforeRequest(({ url, frame, initiatorOrigin }, answer) => {
    // The frame may be gone by now; only what has no origin can have been such a page.
    const isGone = !frame || frame.isDestroyed();
    const isFromPage = frames.pageOf(frame) !== null || (isGone && initiatorOrigin === 'null');
    answer({ cancel: isFromPage && !isPageAddress(url) && !/^(?:data|blob):/.test(url) });
  });
}
