import { PARTS, play, type PlayOptions } from '@fairuz/brand';

type Reaction = PlayOptions['reaction'];

/** What the logo does once, when its picture comes into view. */
export type Act = 'scene' | 'ask' | 'greet' | 'read' | 'look' | 'count';

/** Reactions of the app; the rest are ways the stone looks around under its arc, in `mark.css`. */
const REACTIONS: Partial<Record<Act, Reaction>> = {
  ask: 'puzzled',
  greet: 'hello',
};

const isReduced = matchMedia('(prefers-reduced-motion: reduce)');

/** Brings every logo on the page to life. */
export function start(): void {
  const greeting = greet();
  for (const mark of document.querySelectorAll<HTMLElement>('.mark[data-act]')) {
    void begin(mark, greeting);
  }
}

/** The logo in the header lifts its hat once, before any other logo on the screen moves. */
async function greet(): Promise<void> {
  const logo = document.querySelector<HTMLElement>('.logo');
  const mark = logo?.querySelector<HTMLElement>('.logo-mark');
  if (!logo || !mark) return;
  logo.addEventListener('pointerenter', ({ pointerType }) => {
    if (pointerType === 'mouse') void react(mark, 'wink');
  });
  thank(mark);
  if (isReduced.matches) return;
  await later(700);
  await react(mark, 'hello');
}

/** It is happy when somebody is about to give it a star. */
function thank(mark: HTMLElement): void {
  const star = document.querySelector('.top > a');
  const love = () => void react(mark, 'love');
  star?.addEventListener('pointerenter', love);
  star?.addEventListener('focus', love);
}

async function begin(mark: HTMLElement, greeting: Promise<void>): Promise<void> {
  listen(mark);
  if (isReduced.matches) return;
  await Promise.all([greeting, isWellInView(mark)]);
  await later(650);
  const act = mark.dataset['act'] as Act;
  // It looks at what happens beside it, and `explain.ts` and `looks.ts` say when.
  if (act === 'scene' || act === 'look') return;
  const reaction = REACTIONS[act];
  if (reaction) void react(mark, reaction);
  else mark.dataset['looks'] = 'now';
}

function listen(mark: HTMLElement): void {
  const wink = () => {
    if (mark.dataset['looks'] !== 'now') void react(mark, 'wink');
  };
  mark.addEventListener('click', wink);
  mark.addEventListener('pointerenter', ({ pointerType }) => {
    if (pointerType === 'mouse') wink();
  });
  mark.addEventListener('animationend', ({ animationName }) => {
    if (animationName.endsWith('-stone')) mark.dataset['looks'] = 'done';
  });
}

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isWellInView(mark: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        resolve();
      },
      { threshold: 1, rootMargin: '-12% 0px -10% 0px' },
    );
    seen.observe(mark);
  });
}

const SVG = 'http://www.w3.org/2000/svg';
/** What ends each reaction that is playing now. */
const playing = new WeakMap<HTMLElement, Map<Reaction, () => void>>();
/** These do not end others, and wait for another time. What a scene is about does not. */
const WAITS: Reaction[] = ['wink', 'hello'];
/** Of these none ends the other: the hearts rise from behind the headphones, see `mark.css`. */
const TOGETHER: Reaction[] = ['love', 'humming'];

/** The drawing of a reaction takes the place of the logo while it plays. Waits for its end. */
export async function react(mark: HTMLElement, reaction: Reaction): Promise<void> {
  const others = playing.get(mark) ?? new Map<Reaction, () => void>();
  playing.set(mark, others);
  // The same one goes on, and does not begin anew.
  if (others.has(reaction) || (others.size > 0 && WAITS.includes(reaction))) return;
  for (const [other, end] of others) {
    if (![other, reaction].every((each) => TOGETHER.includes(each))) end();
  }
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'reacting-mark');
  svg.dataset['reaction'] = reaction;
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const part of PARTS) {
    const path = document.createElementNS(SVG, 'path');
    path.dataset['part'] = part;
    svg.append(path);
  }
  await new Promise<void>((resolve) => {
    const end = () => {
      stop();
      others.delete(reaction);
      svg.remove();
      resolve();
    };
    const stop = play(svg, { reaction, cut: 'display', startsAt: performance.now(), onEnd: end });
    others.set(reaction, end);
    // Hearts are behind whatever else there is.
    if (reaction === 'love') mark.prepend(svg);
    else mark.append(svg);
  });
}
