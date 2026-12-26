import {
  between,
  gaze,
  hold,
  marks as marksOf,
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
const WAY = { from: 1.12, to: 0.72 } as const;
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
  const [pages, back, next] = [part('pages'), part('back'), part('next')];
  const [onward, again] = next.children as unknown as [HTMLElement, HTMLElement];
  const papers = [...pages.children] as HTMLElement[];
  const dots = [...scene.querySelectorAll<HTMLElement>('.along-dots i')];
  /** What is said about each part, outside of its page. */
  const words = [...scene.querySelectorAll<HTMLElement>('[data-of]')].filter(
    (el) => !papers.includes(el),
  );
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

  function goTo(to: number) {
    at = to;
    hear('leaf');
    papers.forEach((paper, i) => (paper.inert = i !== at));
    for (const word of words) word.hidden = Number(word.dataset['of']) !== at;
    dots.forEach((dot, i) => (dot.dataset['at'] = i < at ? 'done' : i === at ? 'here' : 'ahead'));
    pages.style.setProperty('--at', String(at));
    pages.style.setProperty('--end', papers[at]!.dataset['end']!);
    const isLast = at === papers.length - 1;
    [onward.hidden, again.hidden] = [isLast, !isLast];
    if (at === 0 && document.activeElement === back) next.focus({ preventScroll: true });
    back.hidden = at === 0;
    // The logo beside it reads along.
    if (logo && !isReduced.matches) logo.dataset['looks'] = 'now';
  }

  next.addEventListener('click', () => goTo((at + 1) % papers.length));
  back.addEventListener('click', () => goTo(at - 1));
  pages.addEventListener('click', ({ target }) => {
    const el = target as Element;
    if (el.closest('.along-note')) return;
    setNote(el.closest('.along-mark') !== null && marks[at]!.ariaExpanded === 'false');
  });
  scene.addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') setNote(false);
  });

  // The other pages are out of sight, so a browser would load them only when they are wanted.
  for (const picture of pages.querySelectorAll('img')) picture.loading = 'eager';

  /* A cursor shows what the marks are for, as somebody scrolls by ------------------------------- */

  const set = marksOf(scene);
  /** They have found out what can be done there. */
  const use = () => set({ yours: false });
  scene.addEventListener('click', use, { capture: true });
  scene.addEventListener('keydown', use, { capture: true });
  if (isReduced.matches) return set({ yours: true });
  const [floor, pointer] = [part('floor'), part('pointer')];
  const first = marks[0]!;
  let way: { from: Spot; to: Spot };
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
        way = {
          from: { x: box.width * 0.86, y: box.height * 0.36 },
          to: { x: box.width * 0.52, y: line.top - box.top + line.height * 0.3 },
        };
      },
      draw(share) {
        if (isTheirs) return;
        const isPointing = share > 0.02 && share < AT.goes;
        point(pointer, toward(way.from, way.to, between(share, AT.moves)));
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
        const isOpen = share >= AT.opens;
        if (!isOpen || !notes[0]!.hasAttribute('hidden')) return;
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
