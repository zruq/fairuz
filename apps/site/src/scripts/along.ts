import {
  between,
  gaze,
  hold,
  marks as marksOf,
  middleOf,
  paintedMark,
  partsOf,
  point,
  type Spot,
  toward,
  track,
} from './scene.ts';
import { react } from './marks.ts';
import { hear } from './sound.ts';

/**
 * How far down the screen the marked passage is when the cursor sets out, and when all is done, in
 * shares of its height. The window goes by like everything else, so there is room for the note.
 */
const WAY = { from: 1.12, to: 0.66 } as const;
/**
 * How far down the window a passage stands, in shares of the height of the book in it. On a small
 * phone there is just room for a long note under it.
 */
const STANDS = 0.42;
/** What the logo says needs so much room over it, in pixels. */
const SAYS_PX = 100;
/** Once the note is open, in milliseconds. */
const STAYS_MS = 450;
/** When each thing happens on that way, from 0 to 1. */
const AT = { moves: [0.05, 0.78], over: 0.7, presses: 0.83, opens: 0.87, goes: 0.97 } as const;

const isReduced = matchMedia('(prefers-reduced-motion: reduce)');

/** A chapter that is read together: a marked passage opens its note, and Next goes on. */
export function along(scene: HTMLElement): void {
  const part = partsOf(scene);
  const logo = paintedMark(scene);
  const [reader, back, next] = [part('reader'), part('back'), part('next')];
  const [onward, again] = next.children as unknown as [HTMLElement, HTMLElement];
  const papers = [...reader.children] as HTMLElement[];
  const dots = [...scene.querySelectorAll<HTMLElement>('.along-dots i')];
  /** What is said about each part, outside of its page. */
  const words = [...scene.querySelectorAll<HTMLElement>('[data-of]')];
  const marks = papers.map((paper) => paper.querySelector<HTMLElement>('.along-mark')!);
  const notes = papers.map((paper) => paper.querySelector<HTMLElement>('.along-note')!);
  let at = 0;

  function setNote(isOpen: boolean) {
    marks[at]!.ariaExpanded = String(isOpen);
    if (isOpen) {
      marks[at]!.removeAttribute('data-new');
      hear('note', { from: scene });
    }
    notes[at]!.hidden = !isOpen;
  }

  /** Moves each part of the book until its passage is in sight, with room for the note under it. */
  function lay() {
    papers.forEach((paper, i) => {
      // Without a style the first one stands as it does without this script.
      paper.style.top ||= '0';
      const line = Number.parseFloat(getComputedStyle(paper).lineHeight);
      // What is seen begins with a whole line.
      const lines = Math.ceil((marks[i]!.offsetTop - reader.offsetHeight * STANDS) / line);
      paper.style.top = `${-line * Math.max(0, lines)}px`;
    });
  }

  function goTo(to: number) {
    at = to;
    hear('leaf');
    papers.forEach((paper, i) => (paper.inert = i !== at));
    for (const word of words) word.hidden = Number(word.dataset['of']) !== at;
    dots.forEach((dot, i) => (dot.dataset['at'] = i < at ? 'done' : i === at ? 'here' : 'ahead'));
    const isLast = at === papers.length - 1;
    [onward.hidden, again.hidden] = [isLast, !isLast];
    if (at === 0 && document.activeElement === back) next.focus({ preventScroll: true });
    back.hidden = at === 0;
    // The logo beside it reads along.
    if (logo && !isReduced.matches) logo.dataset['looks'] = 'now';
  }

  next.addEventListener('click', () => goTo((at + 1) % papers.length));
  back.addEventListener('click', () => goTo(at - 1));
  reader.addEventListener('click', ({ target }) => {
    const el = target as Element;
    if (el.closest('.along-note')) return;
    setNote(!!(el.closest('.along-mark') && notes[at]!.hidden));
  });
  scene.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setNote(false);
    // A passage goes over several lines, which no real button does.
    if (e.target === marks[at] && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      marks[at]!.click();
    }
  });

  // Now, when a font comes and the lines break elsewhere, and when the bar over them gets a line more.
  const sizes = new ResizeObserver(lay);
  for (const el of [reader, ...papers]) sizes.observe(el);

  /* A cursor shows what the marks are for, as somebody scrolls by ------------------------------- */

  const set = marksOf(scene);
  /** They have found out what can be done there. */
  const use = () => set({ yours: false });
  scene.addEventListener('click', use, { capture: true });
  scene.addEventListener('keydown', use, { capture: true });
  if (isReduced.matches) return set({ yours: true });
  const [floor, pointer] = [part('floor'), part('pointer')];
  const first = marks[0]!;
  let way: [from: Spot, to: Spot];
  let isTheirs = false;
  /** How high the passage is on the screen when all is done. No higher than where the room stays. */
  let ends: number = WAY.to;
  const endHold = hold(scene);

  const stop = track(
    floor,
    () => {
      const { top, height } = first.getBoundingClientRect();
      const share = (top + height / 2) / innerHeight;
      return Math.min(1, Math.max(0, (WAY.from - share) / (WAY.from - ends)));
    },
    {
      // Also for somebody who comes back to the page right there.
      from: 0,
      measure() {
        const [box, line] = [floor.getBoundingClientRect(), first.getBoundingClientRect()];
        const { bottom } = scene.closest('.room')!.getBoundingClientRect();
        const under = (bottom - line.top - line.height / 2) / innerHeight;
        ends = Math.max(WAY.to, 1.01 - under);
        way = [{ x: box.width * 0.86, y: box.height * 0.36 }, middleOf(first, floor)];
      },
      draw(share) {
        if (isTheirs) return;
        const isPointing = share > 0.02 && share < AT.goes;
        point(pointer, toward(...way, between(share, AT.moves)));
        if (share > 0 && !scene.hasAttribute('data-marked')) {
          first.setAttribute('data-new', '');
          set({ marked: true });
        }
        set({
          pointing: isPointing,
          over: share > AT.over && share < AT.opens,
          pressed: share > AT.presses && share < AT.opens + 0.03,
        });
        gaze(logo, isPointing ? pointer : null);
        if (share < AT.opens || !notes[0]!.hidden) return;
        setNote(true);
        // It stays open. The cursor is there for a moment longer.
        stop();
        setTimeout(() => {
          if (isTheirs) return;
          take();
          // The logo in the painting says so.
          const over = logo?.getBoundingClientRect().top ?? 0;
          set({ yours: true, under: over < SAYS_PX });
          hear('says', { after: 0.1, from: scene });
          if (logo) void react(logo, 'aha');
        }, STAYS_MS);
      },
    },
  );
  /** From then on, or from the first thing somebody does there, it no longer moves by itself. */
  function take() {
    if (isTheirs) return;
    isTheirs = true;
    stop();
    set({ shows: false, pointing: false, over: false, pressed: false });
    gaze(logo, null);
    void endHold();
  }
  scene.addEventListener('click', take, { capture: true });
  scene.addEventListener('keydown', take, { capture: true });
  set({ shows: true });
  setNote(false);
}
