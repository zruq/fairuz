/** What the scenes share: following the scroll, and small things to change the page with. */
import { hear } from './sound.ts';

/** How long it takes to catch up with the wheel, which moves in steps. */
const EASE_MS = 110;
/** At most this much of a scene in a second, however fast somebody scrolls. */
const MOST = 0.8;

export interface Spot {
  x: number;
  y: number;
}

/** The elements of a scene, by their `data-part`. */
export const partsOf =
  (scene: HTMLElement) =>
  <T extends HTMLElement = HTMLElement>(name: string): T =>
    scene.querySelector<T>(`[data-part='${name}']`)!;

/** How far `at` is between two moments, from 0 to 1, slow at both ends. */
export function between(at: number, [from, to]: readonly [number, number], isEven = false) {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return isEven ? t : t * t * (3 - 2 * t);
}

export const toward = (from: Spot, to: Spot, t: number): Spot => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
});

/** Where the middle of an element is, from the corner of another. */
export function middleOf(el: Element, floor: Element): Spot {
  const [box, from] = [el.getBoundingClientRect(), floor.getBoundingClientRect()];
  return { x: box.left - from.left + box.width / 2, y: box.top - from.top + box.height / 2 };
}

export const point = (pointer: HTMLElement, { x, y }: Spot) => {
  pointer.style.transform = `translate(${x}px, ${y}px)`;
};

/** Whether the page is read from right to left. */
export const isRtl = () => document.documentElement.dir === 'rtl';

export const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Each word of a reply in an element of its own. A link in it is one word. */
export function intoWords(reply: HTMLElement): HTMLElement[] {
  const texts: Text[] = [];
  const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    if (text.parentElement?.closest('.app-link')) continue;
    text.replaceWith(
      ...text.data.split(/(\s+)/).map((piece) => {
        if (!piece.trim()) return piece;
        const word = document.createElement('span');
        word.className = 'word';
        word.textContent = piece;
        return word;
      }),
    );
  }
  for (const link of reply.querySelectorAll('.app-link')) link.classList.add('word');
  return [...reply.querySelectorAll<HTMLElement>('.word')];
}

/** A button that is made here, with what is in it. */
export function buttonOf(content: (Node | string)[], pick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.append(...content);
  button.addEventListener('click', pick);
  return button;
}

/** Turns `data-` attributes of a scene on and off, which its styles go by. */
export const marks = (scene: HTMLElement) => (on: Record<string, boolean>) => {
  for (const [name, isOn] of Object.entries(on)) scene.toggleAttribute(`data-${name}`, isOn);
};

/** When so much of an element is on the screen for the first time. */
export const whenSeen = (el: Element, share: number) =>
  new Promise<void>((resolve) => {
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        seen.disconnect();
        resolve();
      },
      { threshold: share },
    );
    seen.observe(el);
  });

/** Whether a key is pressed for the browser, like Alt and an arrow to go back. */
export const isForBrowser = (e: KeyboardEvent) => e.altKey || e.ctrlKey || e.metaKey;

/** Keeps with this visit that a scene is over, and how high it is then. `Scene.astro` reads it. */
function keepOver(scene: HTMLElement): void {
  const state = history.state as { over?: Record<string, string> } | null;
  const over = { ...state?.over, [scene.dataset['scene']!]: scene.style.height };
  history.replaceState({ ...state, over }, '');
}

/** The logo in the painting of the same room. */
export const paintedMark = (scene: HTMLElement) =>
  scene.closest('.room')?.querySelector<HTMLElement>('.mark') ?? null;

/** How often the logo looks again where something is, in milliseconds. */
const LOOKS_MS = 120;
const looked = new WeakMap<HTMLElement, number>();

/** The logo looks at something that moves, wherever that is on the screen, or no longer does. */
export function gaze(mark: HTMLElement | null, at: Element | null): void {
  if (!mark) return;
  mark.toggleAttribute('data-gazes', at !== null);
  const now = performance.now();
  if (!at || now - (looked.get(mark) ?? 0) < LOOKS_MS) return;
  looked.set(mark, now);
  const { x, y } = middleOf(at, mark);
  const [across, down] = [x - mark.offsetWidth / 2, y - mark.offsetHeight / 2];
  const far = Math.hypot(across, down) || 1;
  // As far as the stone can go under its arc.
  mark.style.setProperty('--gaze-x', `${((across / far) * 2.7).toFixed(2)}px`);
  mark.style.setProperty('--gaze-y', `${((down / far) * (down < 0 ? 0.8 : 1.5)).toFixed(2)}px`);
  mark.style.setProperty('--gaze-lean', `${((across / far) * 4).toFixed(2)}deg`);
}

interface Drawn {
  measure?: () => void;
  draw: (at: number) => void;
  /** Where it begins, if not where somebody is already when the page has loaded. */
  from?: number | undefined;
}

/**
 * Calls `draw` with a number that depends on how far somebody has scrolled, whenever that changes,
 * and `measure` when the size of `el` does. Everything follows from that one number, so what is
 * drawn also runs back. What it returns ends that.
 */
export function track(
  el: Element,
  target: () => number,
  { measure, draw, from = target() }: Drawn,
): () => void {
  let shown = from;
  let before = 0;
  let frame = 0;
  const step = (now: number) => {
    const passed = Math.min(64, now - before);
    before = now;
    const left = target() - shown;
    const most = (MOST * passed) / 1000;
    shown += Math.max(-most, Math.min(most, left * (1 - Math.exp(-passed / EASE_MS))));
    if (Math.abs(left) < 0.0004) shown = target();
    draw(shown);
    // What is drawn can end it.
    frame = isStopped || shown === target() ? 0 : requestAnimationFrame(step);
  };
  /** A scroll can come before the first measuring, and there would be nothing to draw by. */
  let isMeasured = false;
  let isStopped = false;
  const wake = () => {
    if (frame || !isMeasured || shown === target()) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  };
  const sizes = new ResizeObserver(() => {
    measure?.();
    isMeasured = true;
    draw(shown);
    wake();
  });
  sizes.observe(el);
  addEventListener('scroll', wake, { passive: true });
  return () => {
    isStopped = true;
    cancelAnimationFrame(frame);
    sizes.disconnect();
    removeEventListener('scroll', wake);
  };
}

let fingers = 0;
for (const name of ['touchstart', 'touchend', 'touchcancel'] as const) {
  addEventListener(name, ({ touches }) => (fingers = touches.length), { passive: true });
}
/** For so long nobody has scrolled when the page counts as still, in milliseconds. */
const STILL_MS = 180;

/** Things stand beside each other, as in the stylesheets. */
const BESIDE = '(min-width: 980px) and (min-aspect-ratio: 23/20)';
/** At least so long what opened at the end of a story stays, in milliseconds. */
const LOOKS_AT_MS = 1600;

/** When nobody scrolls, and no finger is on the screen. */
const whenStill = () =>
  new Promise<void>((resolve) => {
    let timer = 0;
    const wait = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (fingers > 0) return wait();
        removeEventListener('scroll', wait);
        resolve();
      }, STILL_MS);
    };
    addEventListener('scroll', wait, { passive: true });
    wait();
  });

/**
 * Tracks how far somebody is through a scene that stays on the screen meanwhile, from 0 to 1. Until
 * `end` it follows them back as well. Then it plays out by itself and stays as it is, and what it
 * took to scroll through goes. So it does when it is ended before, by what this returns.
 */
export function follow(
  scene: HTMLElement,
  {
    end,
    share = (length, scrolled) => scrolled / length,
    ...drawn
  }: Drawn & {
    end: number;
    /** How far it is, where it stays for so long and they have scrolled so far. From 0 to 1. */
    share?: (length: number, scrolled: number) => number;
  },
): () => void {
  const stage = partsOf(scene)('stage');
  let isOver = scene.dataset['over'] !== undefined;
  /**
   * How far they can scroll after the end before the page goes on, in pixels: something has opened
   * there that goes by itself. Whoever stops to look at it has had that rest, and it goes.
   */
  const rests = Number.parseFloat(getComputedStyle(scene).getPropertyValue('--rests')) || 0;
  /** Nothing would happen there any more. Nobody sees it go: what is on the screen stays there. */
  async function shorten() {
    if (rests) await later(LOOKS_AT_MS);
    await whenStill();
    const root = document.documentElement;
    const [room, picture] = [
      scene.closest('.room')!,
      scene.closest('.room')!.querySelector('.painting'),
    ];
    const [before, roomBefore] = [scene.getBoundingClientRect(), room.getBoundingClientRect()];
    const pictureBefore = picture?.getBoundingClientRect();
    const length = before.height - stage.offsetHeight;
    const passed = Math.min(length, Math.max(0, -before.top));
    // On a phone that has hidden its address bar, some of it is still in sight under the stage.
    let ahead = Math.min(length - passed, Math.max(0, innerHeight - stage.offsetHeight));
    // Some browsers would make up for it as well, and others do not.
    root.style.overflowAnchor = 'none';
    /** Leaves so much of it, and puts what is on the screen back to where it was. */
    const leave = (rest: number) => {
      scene.style.height = `calc(100svh + ${rest + ahead}px)`;
      // The page is shorter now, so the browser may have scrolled already.
      const { top, height } = scene.getBoundingClientRect();
      const wanted =
        passed === length
          ? before.bottom - height
          : passed > 0
            ? -Math.min(passed, rest)
            : before.top;
      scrollTo({ top: scrollY + top - wanted, behavior: 'instant' });
    };
    leave(0);
    // A tall picture beside it keeps the room as high as itself, and what stands over the scene
    // would come into sight again.
    const slack = room.getBoundingClientRect().height - (roomBefore.height - length) - ahead;
    const over = -Number.parseFloat(getComputedStyle(scene).marginTop);
    const rest = Math.min(length, Math.max(0, slack, over));
    leave(rest);
    if (pictureBefore && pictureBefore.bottom > 0 && pictureBefore.top < innerHeight) {
      const lower = picture!.getBoundingClientRect().top - pictureBefore.top;
      if (lower > 0.5) leave(Math.min(length, rest + lower));
      else if (lower < -0.5) {
        // The end of the room has pushed it up.
        ahead = Math.min(length - passed, ahead - lower);
        leave(rest);
      }
    }
    requestAnimationFrame(() => requestAnimationFrame(() => (root.style.overflowAnchor = '')));
    keepOver(scene);
  }
  function finish() {
    if (isOver) return;
    isOver = true;
    void shorten();
  }
  const stop = track(
    stage,
    () => {
      if (isOver) return 1;
      const { top, height } = scene.getBoundingClientRect();
      const length = Math.max(1, height - stage.offsetHeight - rests);
      return Math.min(1, Math.max(0, share(length, -top)));
    },
    {
      ...drawn,
      from: isOver ? 1 : undefined,
      draw(at) {
        if (at >= end) finish();
        drawn.draw(at);
      },
    },
  );
  return () => {
    stop();
    finish();
  };
}

/**
 * Keeps a room that goes by for a moment, with its lower edge at that of the screen: they scroll on,
 * and it stays (`.holds` in `home.css`). What it returns ends that, once they have had a look.
 */
export function hold(scene: HTMLElement): () => Promise<void> {
  const room = scene.closest<HTMLElement>('.room')!;
  const around = room.parentElement!;
  // Above the screen, all of it would move when that is added.
  if (!matchMedia(BESIDE).matches || room.getBoundingClientRect().top < 0) return async () => {};
  const sizes = new ResizeObserver(() =>
    room.style.setProperty('--high', `${room.offsetHeight}px`),
  );
  sizes.observe(room);
  around.toggleAttribute('data-holds', true);
  return async () => {
    await later(LOOKS_AT_MS);
    await whenStill();
    sizes.disconnect();
    const before = around.getBoundingClientRect();
    around.removeAttribute('data-holds');
    const { bottom, height } = around.getBoundingClientRect();
    // What is on the screen stays where it is, whether they are before it, in it or past it.
    const wanted =
      before.bottom > innerHeight
        ? Math.max(innerHeight, before.bottom - before.height + height)
        : before.bottom;
    scrollTo({ top: scrollY + bottom - wanted, behavior: 'instant' });
  };
}

/** How far something has come up the screen, from one height on it to another. */
const risen = (y: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (from - y / innerHeight) / (from - to)));

/** Where a part that flies in comes from. */
export function comeFrom(el: HTMLElement, x: number, y: number): void {
  el.style.setProperty('--from-x', `${x}px`);
  el.style.setProperty('--from-y', `${y}px`);
}

/**
 * Until a message that was sent is where it stays, in milliseconds: a little less than it moves in
 * `explain.css`. However fast somebody scrolls, no reply comes under it before that.
 */
export const LANDS_MS = 320;

/** A message comes out of the message box, and the tutor waits over that, as in a new chat. */
export function comeFromBox(scene: HTMLElement): void {
  const [box, said, tutor] = ['box', 'said', 'tutor'].map(partsOf(scene)) as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
  ];
  comeFrom(said, 0, middleOf(box, said).y - said.offsetHeight / 2);
  const over = -box.offsetHeight / 2 - 26 - tutor.getBoundingClientRect().height / 2;
  comeFrom(tutor, isRtl() ? -8 : 8, middleOf(box, tutor).y + over);
}

interface Story {
  /** When each thing happens, from 0 to 1. */
  at: {
    /** Something is in the message box. Then the message is written, and sent. */
    writes: number;
    types: readonly [number, number];
    sends: number;
    thinks: number;
    made: number;
    answers: readonly [number, number];
    offers: number;
    /** The pointer goes to what was made, and opens it. */
    goes: readonly [number, number];
    presses: number;
    opens: number;
  };
  measure?: () => void;
  /** Draws what comes before the message, and says what the logo looks at. That can be the pointer. */
  draw?: (at: number) => Element | null;
  /** Once it is open, and it stays. */
  show: () => void;
  /** What comes before the message: from when this comes up until the message box is seen, up to there. */
  first?: [el: HTMLElement, until: number];
}

/**
 * A chat in which something is made, and what was made, which opens at the end. Where not all of it
 * fits on the screen it goes by like everything else, and plays by that. Without a story it is open.
 */
export function tell(scene: HTMLElement, story: Story | null): void {
  const part = partsOf(scene);
  const [chat, made] = [part('chat'), part('made')];
  /** One is under the other, and not beside it. */
  const isUnder = () => made.getBoundingClientRect().top >= chat.getBoundingClientRect().bottom;
  let finish = () => {};
  part('open').addEventListener('click', () => {
    finish();
    made.scrollIntoView({
      block: isUnder() ? 'start' : 'nearest',
      behavior: story ? 'smooth' : 'instant',
    });
  });
  const [box, typed, rest] = [part('box'), part('typed'), part('rest')];
  const message = part('said').textContent!.trim();
  // What is not written yet is there and not seen, so that the box is as high as it will be.
  const write = (letters: number) => {
    typed.textContent = message.slice(0, letters);
    rest.textContent = message.slice(letters);
  };
  write(0);
  if (!story) return;

  const { at: when, first } = story;
  const set = marks(scene);
  set({ acts: true, sent: false });
  const logo = paintedMark(scene);
  const [floor, pointer] = [part('floor'), part('pointer')];
  const words = intoWords(part('reply'));
  let there: Spot;
  let isSent = false;
  /** Whether the message is where it stays, what waits for that, and how far it is meanwhile. */
  let hasLanded = false;
  let landing = 0;
  let shown = 0;
  let isOpen = false;
  made.inert = true;

  const measure = () => {
    set({ measures: true });
    there = middleOf(part('opens'), floor);
    comeFromBox(scene);
    story.measure?.();
    set({ measures: false });
  };
  const draw = (at: number) => {
    shown = at;
    const begins = story.draw?.(at) ?? null;
    const letters = Math.round(between(at, when.types, true) * message.length);
    const before = typed.textContent!.length;
    if (letters !== before) write(letters);
    // Going back, nothing is typed or sent.
    if (letters > before) hear('key', { from: scene });
    const sends = at >= when.sends;
    if (sends && !isSent) hear('send', { from: scene });
    isSent = sends;
    if (!sends) {
      clearTimeout(landing);
      landing = 0;
      hasLanded = false;
    } else if (!hasLanded) {
      landing ||= window.setTimeout(() => {
        hasLanded = true;
        draw(shown);
      }, LANDS_MS);
    }
    const told = hasLanded ? at : Math.min(at, when.sends);
    const writes = at >= when.writes && !sends;
    const seen = sends ? chat : writes ? box : begins;
    const count = Math.round(between(told, when.answers, true) * words.length);
    words.forEach((word, i) => word.toggleAttribute('data-said', i < count));
    const goes = told > when.goes[0] && told < when.opens + 0.03;
    if (goes) {
      const from = { x: there.x + (isRtl() ? -90 : 90), y: there.y + 80 };
      point(pointer, toward(from, there, between(told, when.goes)));
    }
    set({
      pointing: goes || seen === pointer,
      writing: writes,
      ready: writes,
      sent: sends,
      thinking: told >= when.thinks && told < when.made,
      made: told >= when.made,
      offered: told >= when.offers,
      pressed: told >= when.presses && told < when.opens + 0.02,
    });
    if (isOpen) return;
    gaze(logo, goes ? pointer : seen);
    if (told < when.opens) return;
    isOpen = true;
    made.inert = false;
    set({ opened: true });
    hear('click', { from: scene });
    hear('sheet', { after: 0.12, from: scene });
    story.show();
  };
  /** How far they have scrolled since an edge has come up from below, in pixels, also if it stays. */
  const since = (edge: number) =>
    innerHeight -
    edge +
    part('stage').getBoundingClientRect().top -
    scene.getBoundingClientRect().top;
  /** Nobody waits for the message to be written: that begins as soon as they see the box for it. */
  const passed = (length?: number, scrolled = 0) => {
    if (isOpen) return 1;
    const begun = first?.[1] ?? 0;
    const seen = since(box.getBoundingClientRect().bottom);
    if (seen < 0) {
      const before = first ? since(first[0].getBoundingClientRect().top) - seen : 1;
      return begun * Math.max(0, 1 + seen / before);
    }
    if (length) return begun + ((1 - begun) * seen) / (seen - scrolled + length);
    // Beside it there is less room for it all to go by.
    const [sent, told] = isUnder() ? [0.26, 0.52] : [0.16, 0.36];
    const at = seen / innerHeight;
    if (at < sent!) return begun + (at / sent!) * (when.sends - begun);
    const { goes } = when;
    if (at < told!) return when.sends + ((at - sent!) / (told! - sent!)) * (goes[0] - when.sends);
    return goes[0] + risen(made.getBoundingClientRect().top, 1, 0.8) * (1 - goes[0]);
  };
  /** Where not all of it fits on the screen it goes by, see `app.css`. */
  const stays = () => getComputedStyle(part('stage')).position === 'sticky';
  const isStaying = stays();
  const end = isStaying
    ? follow(scene, { measure, draw, end: when.opens, share: passed })
    : track(floor, () => passed(), {
        measure,
        from: 0,
        draw(at) {
          draw(at);
          if (at === 1) end();
        },
      });
  finish = () => {
    if (isOpen) return;
    end();
    draw(1);
  };
  // It can't change in the middle from one to the other.
  addEventListener('resize', () => stays() !== isStaying && finish());
}
