import {
  type KeyShell,
  type MousePress,
  PAGE_MESSAGE_MARK,
  type PageMessage,
  PageMessageSchema,
} from '@fairuz/contracts';

/** A page that saves with every frame of an animation sends 60; one in a loop, thousands. */
export const MOST_MESSAGES_A_SECOND = 300;
/**
 * Reading a message takes as long as the page likes: one with 250,000 objects took over a second.
 * All that a page may keep has been read after 5 ms. So it may take up a tenth of the time, and
 * this much at once.
 */
export const MOST_READING_MS = 500;
const READING_SHARE = 0.1;
const PING_MS = 2500;
/** Many, because a computer can be busy, and a page that is stopped loses where it was. */
const MOST_MISSED = 4;

/** What comes of a message: one of the page's, one to pass over, or one too many. */
export type Heard =
  | { kind: 'message'; message: PageMessage }
  | { kind: 'other' }
  | { kind: 'flood' };

/** Reads what a page sends, and notices when it sends without end, which would hold up the window. */
export class PageListener {
  private second = 0;
  private count = 0;
  private reading = 0;
  private last = 0;

  /** `read` gives what was sent, which is unpacked only then. */
  hear(read: () => unknown, clock = () => performance.now()): Heard {
    const now = clock();
    const second = Math.floor(now / 1000);
    if (second !== this.second) {
      this.second = second;
      this.count = 0;
    }
    if (++this.count > MOST_MESSAGES_A_SECOND) return { kind: 'flood' };
    const data = read();
    this.reading = Math.max(0, this.reading - (now - this.last) * READING_SHARE) + clock() - now;
    this.last = now;
    if (this.reading > MOST_READING_MS) return { kind: 'flood' };
    if (!data || typeof data !== 'object') return { kind: 'other' };
    if ((data as { mark?: unknown }).mark !== PAGE_MESSAGE_MARK) return { kind: 'other' };
    const parsed = PageMessageSchema.safeParse(data);
    return parsed.success ? { kind: 'message', message: parsed.data } : { kind: 'other' };
  }
}

/** Whether a message is from this page, or from a frame it has put into itself. */
export function isFrom({ source, origin }: MessageEvent, page: Window | null): boolean {
  // Its frame is gone by now, and it may have been in any page that is open.
  if (!source) return origin === 'null';
  let at: Window | undefined = source as Window;
  while (at && at !== page) at = at.parent === at ? undefined : at.parent;
  return at !== undefined;
}

/**
 * Asks a page now and then whether it is still there. Nothing else tells: Electron does not report a
 * frame that hangs, or one whose process was ended. Returns how to stop asking.
 */
export function watchHeartbeat(options: { ping: () => void; onSilent: () => void }): {
  alive: () => void;
  stop: () => void;
} {
  /** Counted, not timed: a computer that wakes up finds the clock hours on. */
  let missed = 0;
  const timer = setInterval(() => {
    // Timers of a window that is not shown run late or not at all, here and in the page.
    if (document.visibilityState === 'hidden') {
      missed = 0;
      return;
    }
    if (missed >= MOST_MISSED) {
      options.onSilent();
      return;
    }
    missed++;
    options.ping();
  }, PING_MS);
  return {
    alive: () => {
      missed = 0;
    },
    stop: () => clearInterval(timer),
  };
}

/**
 * A page that takes the focus this often while the learner is elsewhere does it on purpose or in a
 * loop. Each time costs them a letter or two of what they write. Once is common, for a field that is
 * there to be filled in.
 */
const MOST_THEFTS = 3;
const THEFTS_MS = 60_000;
/** One is noticed in several ways: by the window, by the shell, and with each key. */
const ONE_THEFT_MS = 400;

/** For what the window hears of a press and what the shell tells of it to come together. */
const MEET_MS = 60;
/** What is written in. */
const FIELD = 'input, textarea, [contenteditable="true"]';
/** From pressing Tab until the frame it leads to has the focus. Mostly under 10 ms. */
const TAB_MS = 100;

/**
 * The page the learner is in. Kept once for the window, so that going from one to another can never
 * leave them in two.
 */
let inside: { frame: HTMLIFrameElement; onLeave: () => void } | null = null;

/** The frames of all pages. Only a press takes anybody into one, and never the focus given back. */
const pages = new Set<Element>();

/**
 * Where the shell has the corner of the window. It counts from there, so this is zero. Should a
 * system count otherwise, a press that both heard of says how.
 */
let origin = { left: 0, top: 0 };
let heardLast: { x: number; y: number; at: number } | null = null;
let toldLast: (MousePress & { at: number }) | null = null;

const isNear = (a: number, b: number) => Math.abs(a - b) < 2;

function learnOrigin(): void {
  if (!heardLast || !toldLast || toldLast.isRelease) return;
  const isSame = isNear(heardLast.x, toldLast.x) && isNear(heardLast.y, toldLast.y);
  if (isSame && Math.abs(heardLast.at - toldLast.at) < MEET_MS) origin = toldLast;
}

/** What is under the pointer, in the window. */
const elementAt = ({ left, top, x, y }: MousePress): Element | null =>
  document.elementFromPoint?.(left - origin.left + x, top - origin.top + y) ?? null;

/** What there is to write in under it. */
const fieldAt = (press: MousePress) => elementAt(press)?.closest<HTMLElement>(FIELD) ?? null;

/** What got a press: the window, one of its frames, or neither, which is a list that is open. */
function whereIs(press: MousePress): 'window' | HTMLIFrameElement | null {
  const left = press.left - origin.left;
  const top = press.top - origin.top;
  if (isNear(left, 0) && isNear(top, 0)) return 'window';
  const isAt = (frame: HTMLIFrameElement) => {
    const at = frame.getBoundingClientRect();
    // Beside it, that was a list which a page has put on its own corner.
    const isWithin = press.x >= 0 && press.y >= 0 && press.x < at.width && press.y < at.height;
    return (
      isWithin && isNear(left, at.left + frame.clientLeft) && isNear(top, at.top + frame.clientTop)
    );
  };
  return [...document.querySelectorAll('iframe')].find(isAt) ?? null;
}

/**
 * Keeps the keyboard where the learner put it. A page can take the focus whenever it likes, and
 * would then get what they write in the chat; neither `sandbox` nor a policy forbids it, and
 * `inert` on the frame only hides from the window that it happens. So the shell lets no key through
 * to a page until the window says that the learner went there, and the focus is handed back. That
 * they went there is never taken from the page itself, or guessed from where the pointer is:
 *
 * - **Mouse:** the shell says which frame got a press. It does not follow from who has the focus: a
 *   list that is open in a page takes a press, whatever it lies over, and a page can take the focus
 *   back at once.
 * - **Tab:** the key was pressed here just before, and nothing in the window used it or got the focus.
 * - **Touch:** neither hears of it. So a clear cover lies over the page until they tap it.
 *
 * (Tried with a real mouse and keyboard, Electron 45.8.2 on Wayland, 2026-12-24.)
 */
export function guardFocus(
  pageId: string,
  frame: HTMLIFrameElement,
  /** Holds the frame and nothing else, and is what the cover is laid out in. */
  around: HTMLElement,
  told: {
    /** They went to the page. Nothing else tells, since its presses stay in the frame. */
    onEnter: () => void;
    onThief: () => void;
  },
  { shell, hasTouch = false }: { shell?: KeyShell; hasTouch?: boolean } = {},
): () => void {
  const isElsewhere = (element: EventTarget | null): element is HTMLElement =>
    element instanceof HTMLElement && !pages.has(element) && element !== document.body;
  pages.add(frame);
  let before = isElsewhere(document.activeElement) ? document.activeElement : null;
  let tabbedAt = Number.NEGATIVE_INFINITY;
  let pressedHere = Number.NEGATIVE_INFINITY;
  let thefts: number[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const over = new AbortController();
  const options = { signal: over.signal, capture: true };
  const soon = (run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, MEET_MS);
    timers.add(timer);
  };

  const cover = hasTouch ? document.createElement('div') : null;
  if (cover) {
    cover.setAttribute('aria-hidden', 'true');
    cover.style.cssText = 'position:absolute;inset:0';
    around.append(cover);
  }

  const me = {
    frame,
    onLeave: () => {
      if (cover) cover.hidden = false;
    },
  };
  const leave = () => {
    if (inside !== me) return;
    inside = null;
    me.onLeave();
    shell?.setIn(null);
  };
  /** Into a frame of something else, of which the window hears nothing. */
  const goneElsewhere = () => {
    if (isElsewhere(document.activeElement)) before = document.activeElement;
    leave();
  };
  const enter = () => {
    thefts = [];
    // Said each time, should the shell think otherwise.
    shell?.setIn(pageId);
    if (inside === me) return;
    inside?.onLeave();
    inside = me;
    if (cover) cover.hidden = true;
    told.onEnter();
  };
  // The window may have loaded again while they were in one.
  if (!inside) shell?.setIn(null);

  const giveBack = () => {
    frame.blur();
    window.focus();
    if (inside) {
      // It may still count as the one with the focus, and would do nothing.
      inside.frame.blur();
      inside.frame.focus();
    } else if (before?.isConnected) {
      // It may still think it has the focus, and would do nothing.
      before.blur();
      before.focus({ preventScroll: true });
    }
  };
  const handBack = () => {
    giveBack();
    const now = Date.now();
    if (now - (thefts.at(-1) ?? 0) < ONE_THEFT_MS) return;
    thefts = [...thefts.filter((at) => now - at < THEFTS_MS), now];
    if (thefts.length >= MOST_THEFTS) told.onThief();
  };
  /** To something in the window, with a press that a list of this page got. */
  const wentTo = (field: HTMLElement | null) => {
    if (inside !== me) return;
    leave();
    if (field) before = field;
    giveBack();
  };
  let pressedInList = false;
  /** Not at once: that it was a press can come a moment later. Until then the shell keeps the keys. */
  const doubt = () => soon(() => (inside === me ? undefined : handBack()));

  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (!isElsewhere(target)) return;
      before = target;
      tabbedAt = Number.NEGATIVE_INFINITY;
      leave();
    },
    options,
  );
  document.addEventListener(
    'pointerdown',
    ({ target, pointerType, clientX, clientY }) => {
      pressedHere = performance.now();
      heardLast = { x: clientX, y: clientY, at: pressedHere };
      learnOrigin();
      // While a page has only just come, the browser still gives the window what is pressed there.
      if (target === frame) return enter();
      if (target !== cover) return leave();
      if (pointerType !== 'touch') return;
      enter();
      frame.focus();
    },
    options,
  );
  // A mouse goes through the cover: it is there before it presses.
  cover?.addEventListener(
    'pointerenter',
    ({ pointerType }) => {
      if (pointerType !== 'touch') cover.hidden = true;
    },
    options,
  );
  around.addEventListener(
    'pointerleave',
    () => {
      if (cover) cover.hidden = inside === me;
    },
    options,
  );
  // Last of all, when it is known whether something here used the key. One that the shell passed on
  // was pressed in a page and leads nowhere.
  window.addEventListener(
    'keydown',
    ({ key, ctrlKey, metaKey, altKey, isTrusted, defaultPrevented }) => {
      const leads = key === 'Tab' && isTrusted && !defaultPrevented;
      const isPlain = !ctrlKey && !metaKey && !altKey;
      tabbedAt = leads && isPlain ? performance.now() : Number.NEGATIVE_INFINITY;
    },
    { signal: over.signal },
  );
  window.addEventListener(
    'blur',
    () => {
      if (document.activeElement !== frame || inside === me) return;
      if (performance.now() - tabbedAt < TAB_MS) enter();
      else doubt();
    },
    options,
  );
  const stopHearing = [
    shell?.onRefused((refused) => (refused === pageId ? doubt() : undefined)),
    shell?.onLeft(goneElsewhere),
    shell?.onShortcut((pressedIn, shortcut) => {
      if (pressedIn !== pageId) return;
      const init = { ...shortcut, bubbles: true, cancelable: true };
      document.body.dispatchEvent(new KeyboardEvent('keydown', init));
    }),
    shell?.onPressed((press) => {
      const at = performance.now();
      toldLast = { ...press, at };
      learnOrigin();
      const where = whereIs(press);
      if (!press.isRelease) pressedInList = where === null;
      // Letting go says nothing by itself: they may have dragged something here. But a press beside
      // a list only closes it, and where the mouse is let go is then where they pressed.
      else if (!pressedInList) return;

      if (where === frame) {
        enter();
        // Not at once: it would overtake the focus that the press brings, maybe into a frame in it.
        soon(() => {
          if (inside === me && document.activeElement !== frame) frame.focus();
        });
      } else if (where === 'window') {
        // Of a press there, the window hears itself, and when it is busy, before it hears of an older
        // one in a page. While a page has only just come, a press in that is told as one here.
        if (press.isRelease) wentTo(fieldAt(press));
        else if (elementAt(press) !== frame) leave();
      } else if (where) {
        if (isElsewhere(where)) before = where;
        leave();
      } else if (press.isRelease) {
        // A page that is busy closes its list late, and gets this as well. So over something to
        // write in, that is where they are, though they may have picked what lies over it: what they
        // write must not go to a page by mistake.
        const field = fieldAt(press);
        if (field) wentTo(field);
      } else {
        // A list, so nothing changes. Only while they are in no page can it be this one all the
        // same, on a system where the places are not known yet.
        soon(() => {
          if (inside || pressedHere > at - MEET_MS) return;
          if (document.activeElement === frame && frame.matches(':hover')) enter();
        });
      }
    }),
  ];
  return () => {
    over.abort();
    pages.delete(frame);
    for (const stop of stopHearing) stop?.();
    for (const timer of timers) clearTimeout(timer);
    cover?.remove();
    leave();
  };
}
