import { copyLine } from './copy-line.ts';
import { between, follow, marks, partsOf } from './scene.ts';

/** Of the quarter that each end has: while it is written, and then the window has what it asks for. */
const WRITES = [0.06, 0.5] as const;
const COMES = 0.54;
/** Something is done with it, and that shows. */
const USED = 0.68;
const SHOWS = 0.78;
/** The field is there, and there is nothing more to scroll through. */
const END = 0.9;
/** How long the tea takes, in seconds. */
const TEA = 240;
/**
 * One that somebody chose is in the window at once. So long it is written meanwhile, and so long it
 * takes until all of it was shown, in milliseconds.
 */
const CHOSEN = { writes: 350, plays: 1700 };
/** It begins a little before the scene stands still, in shares of the screen. */
const EARLY = 0.3;

/** Plays the sentence and its four ends. From then on each comes when it is chosen. */
export function wishes(scene: HTMLElement): void {
  const part = partsOf(scene);
  const set = marks(scene);
  const [own, does, clock] = [part('own'), part('does'), part('clock')];
  const ends = [...scene.querySelectorAll<HTMLElement>('[data-wish]')];
  const letters = ends.map((end) => [...end.querySelectorAll('.wish-word > i')]);
  const last = ends.length - 1;
  const give = copyLine(scene);
  const mine = () => own.textContent!.trim();
  let now = -1;

  const sayWish = () => {
    const words = now < last ? ends[now]!.dataset['wish']! : mine().replace(/[.。]$/, '');
    give(now < last ? words : words ? `${words}.` : '…');
  };
  /** `written` is for one that was chosen: how much of it is, from 0 to 1. */
  const show = (at: number, written?: number) => {
    const quarter = Math.min(last, Math.floor(at * ends.length));
    const t = at * ends.length - quarter;
    letters.forEach((parts, i) => {
      const share = written ?? between(t, WRITES, true);
      const count = i === quarter ? Math.round(share * parts.length) : 0;
      parts.forEach((each, j) => each.toggleAttribute('data-written', j < count));
    });
    if (quarter !== now) {
      now = quarter;
      ends.forEach((end, i) => end.toggleAttribute('data-now', i === quarter));
      sayWish();
    }
    const isThere = t >= COMES || quarter === last;
    // The one before stays until this one has been written.
    const shown = isThere ? quarter : quarter - 1;
    const isUsed = !isThere || t >= USED;
    const isShown = !isThere || t >= SHOWS;
    const steeped = isThere ? between(t, [COMES, SHOWS], true) : 1;
    const left = Math.round(TEA * (1 - steeped));
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    set({
      keeps: shown === 0,
      kept: shown === 0 && isUsed,
      quotes: shown === 0 && isShown,
      tea: shown === 1,
      steeped: shown === 1 && left === 0,
      home: shown === 2,
      settings: shown === last,
    });
  };

  own.oninput = () => {
    const text = mine();
    if (now !== last) choose(last);
    // A browser leaves a line break in an empty field, and then what stands in it is not seen.
    if (!text) own.textContent = '';
    // What they write can be in any language, and what stands there before is in that of the page.
    own.dir = text ? 'auto' : '';
    does.textContent = text
      ? `${text[0]!.toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`
      : does.dataset['does']!;
    sayWish();
  };
  own.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    part('copy').click();
  };

  set({ acts: true });
  const isStill = scene.dataset['plays'] === undefined;
  let frame = 0;
  let isChosen = false;
  const end = isStill
    ? () => {}
    : follow(scene, {
        end: (last + END) / ends.length,
        share: (length, scrolled) =>
          (scrolled + innerHeight * EARLY) / (length + innerHeight * EARLY),
        draw: (at) => !isChosen && show(Math.min(at, 0.9999)),
      });
  if (isStill) show(SHOWS / ends.length);
  const choose = (i: number) => {
    if (!isChosen) end();
    isChosen = true;
    cancelAnimationFrame(frame);
    if (isStill || i === last) return show((i + 0.99) / ends.length);
    const start = performance.now();
    const step = (time: number) => {
      const passed = Math.max(0, time - start);
      const t = Math.min(0.99, COMES + (1 - COMES) * (passed / CHOSEN.plays));
      show((i + t) / ends.length, Math.min(1, passed / CHOSEN.writes));
      if (t < 0.99) frame = requestAnimationFrame(step);
    };
    step(start);
  };
  ends.forEach((each, i) => {
    each.querySelector('button')?.addEventListener('click', () => choose(i));
  });
  own.onfocus = () => now !== last && choose(last);
}
