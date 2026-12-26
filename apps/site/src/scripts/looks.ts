import { earthIn, FROM, jupiterIn, pathOf, type Point, seenFrom, TO } from '../book/jupiter.ts';
import {
  between,
  comeFrom,
  gaze,
  isForBrowser,
  marks,
  middleOf,
  paintedMark,
  partsOf,
  point,
  type Spot,
  tell,
  toward,
  whenSeen,
} from './scene.ts';
import { hear } from './sound.ts';

/** From the first year to the last. */
const RUN_MS = 13_000;
/** Of a year. */
const KEY_STEP = 0.25;
/** From one place to the other. */
const GO_MS = 1300;
/** When each thing happens, from 0 to 1. */
const AT = {
  /** The pointer comes in, and draws the box. */
  comes: [0.02, 0.07],
  draws: [0.07, 0.19],
  /** What is in it goes into the message box, and the question after it. */
  writes: 0.2,
  types: [0.23, 0.4],
  sends: 0.44,
  /** The tutor makes something for it, and then says so. */
  thinks: 0.48,
  made: 0.58,
  answers: [0.6, 0.81],
  offers: 0.83,
  /** The pointer goes to what was made, and opens it. */
  goes: [0.86, 0.93],
  presses: 0.95,
  opens: 0.97,
} as const;
/** Once it is open, until the planets move. */
const RUNS_MS = 1100;
/** The logo looks on for a while when nothing moves any more. */
const STAYS_MS = 3000;

const isReduced = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Jupiter as seen from the Earth or from the Sun, in any year of the figure. */
export function looks(scene: HTMLElement): void {
  const part = partsOf(scene);
  const set = marks(scene);
  const logo = paintedMark(scene);
  const drawing = <T extends SVGElement>(name: string) => part<never>(name) as T;
  const [play, year, shown] = [part('play'), part<HTMLInputElement>('year'), part('shown')];
  const places = [...scene.querySelectorAll<HTMLElement>('[data-stand]')];
  const words = [...scene.querySelectorAll<HTMLElement>('[data-from]')];

  let now = TO;
  /** 1 on the Earth, 0 on the Sun, and on the way in between. */
  let standing = 1;
  let goes: { from: number; to: number; since: number } | null = null;
  let isRunning = false;
  let before = 0;
  let frame = 0;
  let rest = 0;

  const put = (name: string, { x, y }: Point) =>
    drawing(name).setAttribute('transform', `translate(${x.toFixed(3)} ${y.toFixed(3)})`);

  function draw() {
    const earth = earthIn(now);
    const [e, s, j] = [earth, { x: 0, y: 0 }, jupiterIn(now)].map((at) =>
      seenFrom(standing, at, earth),
    ) as [Point, Point, Point];
    drawing('path').setAttribute('d', pathOf(standing, now));
    drawing('earth-orbit').setAttribute('transform', `scale(${1 - standing})`);
    drawing('sun-orbit').setAttribute('transform', `scale(${-standing})`);
    put('sun', s);
    put('earth', e);
    put('jupiter', j);
    const sight = drawing('sight');
    for (const [name, value] of Object.entries({ x1: e.x, y1: e.y, x2: j.x, y2: j.y })) {
      sight.setAttribute(name, value.toFixed(3));
    }
    // Each name on the side that is turned away from the others.
    put('earth-name', { x: e.x + earth.x * 0.95, y: e.y + earth.y * 0.62 });
    put('sun-name', { x: s.x - earth.x * 0.95, y: s.y - earth.y * 0.62 });
    const far = Math.hypot(j.x, j.y);
    // Beside the line to the Earth, not on it.
    const [towardX, towardY] = [j.x / far, j.y / far];
    put('jupiter-name', {
      x: j.x - towardX * 0.95 - towardY * 0.95,
      y: j.y - towardY * 0.6 + towardX * 0.45,
    });
    year.value = String(now);
    const text = String(Math.floor(now));
    if (shown.textContent !== text) shown.textContent = year.ariaValueText = text;
  }

  function step(at: number) {
    // The time of the first frame can be a little before it was asked for.
    const passed = Math.max(0, Math.min(64, at - before));
    before = at;
    if (goes) {
      const t = Math.min(1, (at - goes.since) / GO_MS);
      standing = goes.from + (goes.to - goes.from) * smooth(t);
      if (t === 1) goes = null;
    }
    if (isRunning) {
      now = Math.min(TO, now + ((TO - FROM) * passed) / RUN_MS);
      if (now === TO) {
        run(false);
        scene.setAttribute('data-ends', '');
      }
    }
    draw();
    frame = goes || isRunning ? requestAnimationFrame(step) : 0;
    watch(drawing('jupiter'));
  }
  function watch(what: Element) {
    if (isReduced.matches) return;
    gaze(logo, what);
    clearTimeout(rest);
    rest = window.setTimeout(() => gaze(logo, null), STAYS_MS);
  }
  function wake() {
    if (frame) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  }

  function run(isOn: boolean) {
    isRunning = isOn;
    scene.toggleAttribute('data-runs', isOn);
    play.ariaPressed = String(isOn);
    if (isOn) wake();
  }

  /** From the first thing somebody does, nothing moves by itself. */
  let isTheirs = false;
  scene.addEventListener('pointerdown', (e) => {
    if (part('made').contains(e.target as Node)) isTheirs = true;
  });
  scene.addEventListener('keydown', () => (isTheirs = true));

  play.addEventListener('click', () => {
    hear('tap');
    if (!isRunning && now === TO) now = FROM;
    run(!isRunning);
  });
  year.addEventListener('input', () => {
    run(false);
    now = Number(year.value);
    wake();
  });
  // By key a quarter of a year at a time. The steps of the slider are for a hand.
  year.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step || isForBrowser(e)) return;
    e.preventDefault();
    run(false);
    now = Math.min(TO, Math.max(FROM, now + step * KEY_STEP));
    wake();
  });
  for (const place of places) {
    place.addEventListener('click', () => {
      hear('tap');
      const to = Number(place.dataset['stand']);
      for (const each of places) each.ariaPressed = String(each === place);
      for (const word of words) word.hidden = Number(word.dataset['from']) !== to;
      if (isReduced.matches) standing = to;
      else goes = { from: standing, to, since: performance.now() };
      wake();
    });
  }

  set({ moves: true });
  if (scene.dataset['plays'] === undefined) {
    draw();
    return tell(scene, null);
  }

  /* As it plays --------------------------------------------------------------------------------- */

  now = FROM;
  draw();
  const [floor, figure, box] = [part('floor'), part('figure'), part('drawn')];
  const [reader, pointer, chip] = [part('reader'), part('pointer'), part('chip')];
  let spots: Record<'away' | 'from' | 'to', Spot>;
  /** How far the box was drawn. Not known at first. */
  let drawn = 1;

  tell(scene, {
    at: AT,
    measure() {
      // As far down on the page as the figure is, where not all of that is in sight.
      reader.scrollTop = figure.offsetTop + figure.offsetHeight + 24 - reader.clientHeight;
      const [at, around] = [floor.getBoundingClientRect(), figure.getBoundingClientRect()];
      const from = { x: around.left - at.left, y: around.top - at.top };
      spots = {
        away: { x: from.x + around.width * 0.4, y: from.y + around.height * 0.3 },
        from,
        to: { x: from.x + around.width, y: from.y + around.height },
      };
      // It is cut out, and gets as small as it is in the message.
      const [cut, chipAt] = [middleOf(figure, floor), middleOf(chip, floor)];
      comeFrom(chip, cut.x - chipAt.x, cut.y - chipAt.y);
      chip.style.setProperty('--from-scale', String(around.width / chip.offsetWidth));
    },
    /** The box is drawn. */
    draw(at) {
      const draws = between(at, AT.draws);
      box.style.setProperty('--drawn', String(draws));
      const { away, from, to } = spots;
      point(
        pointer,
        draws > 0 ? toward(from, to, draws) : toward(away, from, between(at, AT.comes)),
      );
      set({ draws: draws > 0, drawing: draws > 0 && draws < 1 });
      if (draws > 0 && drawn === 0) hear('pencil', { from: scene });
      if (draws === 1 && drawn < 1) hear('shutter', { from: scene });
      drawn = draws;
      return at > 0.004 ? pointer : null;
    },
    first: [figure, AT.draws[1]],
    show() {
      watch(part('made'));
      void whenSeen(part('sky'), 0.6).then(() => setTimeout(() => !isTheirs && run(true), RUNS_MS));
    },
  });
}
