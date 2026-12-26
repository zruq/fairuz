import { draw as drawMark, frameOf, NODS, PARTS } from '@fairuz/brand';
import { beat } from './sound.ts';

/** Moments of the reaction “sleepy”: fast asleep, nodding too far, and awake again. */
export const ASLEEP = 1760;
const CAUGHT = 2150;
const WAKES_MS = 1450;
/** How long it looks around before it nods off again. */
const STAYS_MS = 1800;
/** “Humming” from the last nod on: it takes the headphones off again. */
const DONE = NODS.from + NODS.each * NODS.count;
const HUMS_MS = 3400;
/** Where the lowest corner of the stone stands, in the 24 units of the mark. */
const BOOK = 21.62;

/** The logo at a moment of falling asleep, and how much lower it lies as the stone gets flat. */
export function drawingAt(t: number) {
  const { arc, nuqta } = frameOf('sleepy', t, 'display');
  const lowest = Math.max(...nuqta.match(/ [\d.]+/g)!.map(Number));
  // When it wakes up it hops, and that is not to be held down.
  const lies = Math.max(0, Math.min(1, 1 - (t - CAUGHT) / 140));
  return { arc, nuqta, down: (BOOK - lowest) * lies };
}

/** How high the stone is, which gets flat when it falls asleep. */
function heightAt(t: number): number {
  const all = drawingAt(t)
    .nuqta.match(/ [\d.]+/g)!
    .map(Number);
  return Math.max(...all) - Math.min(...all);
}

/** The moment it is at, so long after it was woken: up, back to sleep, and then it breathes. */
function momentAt(passed: number): number {
  if (passed < WAKES_MS) return CAUGHT + passed;
  // Nobody falls asleep as fast as in the reaction.
  const t = (passed - WAKES_MS - STAYS_MS) / 2.4;
  return t < ASLEEP ? Math.max(0, t) : ASLEEP + Math.sin((t - ASLEEP) / 375) * 130;
}

/** It breathes, wakes up when touched or for music switched on beside it, and falls asleep again. */
export function sleep(foot: HTMLElement): void {
  const mark = foot.querySelector<HTMLButtonElement>('.sleeper')!;
  const svg = mark.querySelector('svg')!;
  const whole = svg.querySelector('g')!;
  whole.replaceChildren(
    ...PARTS.map((part) => {
      const path = document.createElementNS(svg.namespaceURI, 'path') as SVGPathElement;
      path.dataset['part'] = part;
      return path;
    }),
  );
  const draw = (reaction: 'sleepy' | 'humming', t: number) => {
    drawMark(svg, frameOf(reaction, t, 'display'));
    const down = reaction === 'sleepy' ? drawingAt(t).down : 0;
    whole.setAttribute('transform', `translate(0 ${down})`);
  };
  const say = (isAwake: boolean) =>
    (mark.ariaLabel = mark.dataset[isAwake ? 'hums' : 'wakes'] as string);

  const { matches: isReduced } = matchMedia('(prefers-reduced-motion: reduce)');
  // Long ago, so it is asleep by now.
  let woken = -1e5;
  const wake = () => {
    const now = performance.now();
    if (now - woken < WAKES_MS + STAYS_MS) return;
    // Touched while it nods off, it goes on from there, and does not fall asleep first.
    const height = heightAt(momentAt(now - woken));
    let from = 0;
    for (let t = 0; t < 500; t += 20) {
      const off = (at: number) => Math.abs(heightAt(CAUGHT + at) - height);
      if (off(t) < off(from)) from = t;
    }
    woken = now - from;
    if (!isReduced) return;
    draw('sleepy', 0);
    setTimeout(() => draw('sleepy', ASLEEP), STAYS_MS);
  };

  /** When it puts on its headphones, or null. */
  let puts: number | null = null;
  /** The beat it nods from. It waits for an even one, so that it sways as it does in “humming”. */
  let joins = 0;
  /** The moment of “humming” it is at, and when that was, for when the music stops. */
  let last = { t: 0, now: 0 };
  /** With that music it hums, to its beats and for as long as it plays. */
  function hum(now: number): boolean {
    const at = beat();
    if (puts === null) {
      if (at === null) return false;
      wake();
      puts = Math.max(now, woken + WAKES_MS);
      joins = -1;
      say(true);
    }
    if (now < puts) return false;
    if (at === null || last.t > DONE) {
      // It lands first, wherever it is.
      const lands =
        NODS.from + NODS.each * Math.max(0, Math.ceil((last.t - NODS.from) / NODS.each));
      const passed = last.t + now - last.now;
      const t = last.t > DONE || passed < lands ? passed : DONE + passed - lands + 1;
      if (t >= HUMS_MS) {
        // It looks around, and then nobody sings to it any more.
        woken = now - WAKES_MS;
        puts = null;
        last = { t: 0, now };
        say(false);
        return false;
      }
      last = { t, now };
    } else {
      const passed = now - puts;
      // The music has begun again.
      if (joins > at + 2) joins = -1;
      if (passed >= NODS.from && joins < 0) joins = Math.ceil(at / 2) * 2;
      const nods = joins < 0 ? 0 : Math.max(0, at - joins);
      const t = NODS.from + NODS.each * (nods < 1 ? nods : 1 + ((nods - 1) % 2));
      last = { t: Math.min(passed, t), now };
    }
    draw('humming', last.t);
    return true;
  }

  draw('sleepy', ASLEEP);
  mark.disabled = false;
  say(false);
  mark.onclick = wake;
  mark.onpointerenter = ({ pointerType }) => {
    if (pointerType === 'mouse') wake();
  };
  if (isReduced) return;

  let frame = 0;
  const step = (now: number) => {
    if (!hum(now)) draw('sleepy', momentAt(now - woken));
    frame = requestAnimationFrame(step);
  };
  new IntersectionObserver((entries) => {
    cancelAnimationFrame(frame);
    if (entries.at(-1)!.isIntersecting) frame = requestAnimationFrame(step);
  }).observe(mark);
}
