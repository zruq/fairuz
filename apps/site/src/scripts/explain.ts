import { react } from './marks.ts';
import { hear } from './sound.ts';
import {
  between,
  comeFrom,
  comeFromBox,
  follow,
  gaze,
  intoWords,
  LANDS_MS,
  marks,
  middleOf,
  paintedMark,
  partsOf,
  point,
  type Spot,
  toward,
} from './scene.ts';

/** When each thing happens, from 0 to 1. */
const AT = {
  /** The pointer comes in, and draws along the line. */
  points: [0, 0.04],
  selects: [0.04, 0.16],
  offers: 0.17,
  /** It goes to Ask. */
  reaches: [0.19, 0.255],
  asks: 0.27,
  writes: [0.32, 0.445],
  sends: 0.465,
  answers: [0.52, 0.775],
  /** It comes back for the link in the reply, and goes along it. */
  links: [0.795, 0.88],
  follows: 0.9,
} as const;

/** When the pointer presses something: Ask, the button that sends, and the link. */
const PRESSED = [AT.asks, AT.sends, AT.follows];

/** Under the bar, when the pages are turned as far as it needs, in pixels. */
const GAP = 8;

/** Plays a question about a line of a book, and its answer. It is only looked at. */
export function explain(scene: HTMLElement): void {
  const part = partsOf(scene);
  const set = marks(scene);
  const logo = paintedMark(scene);
  const [floor, reader, pointer, bar] = [
    part('floor'),
    part('reader'),
    part('pointer'),
    part('bar'),
  ];
  const [strip, source, ask] = [part('strip'), part('source'), part('ask')];
  const reply = part('reply');
  const [box, chip, typed] = [part('box'), part('chip'), part('typed')];

  const furthest = () => reader.scrollHeight - reader.clientHeight;
  const within = (top: number) => Math.min(furthest(), Math.max(0, top));
  /** From the top of the first page, however far they are turned. */
  const topOf = (el: HTMLElement) => (el.offsetParent as HTMLElement).offsetTop + el.offsetTop;
  /** How far the pages are turned for the line, with the bar under it, and for the source. */
  const forLine = () => within(topOf(bar) + bar.offsetHeight + GAP - reader.clientHeight);
  const forSource = () => within(topOf(source) + source.offsetHeight / 2 - reader.clientHeight / 2);

  // Where nothing plays it stands as it ends, and the line may be far down on its page.
  if (scene.dataset['plays'] === undefined) {
    new ResizeObserver(() => reader.scrollTo({ top: forLine(), behavior: 'instant' })).observe(
      reader,
    );
    return;
  }

  /** The edges of each word of the line, in shares of the page. It is Arabic: right to left. */
  const line = strip.dataset['words']!.split(',').map((word) => {
    const [x, width] = word.split(' ').map(Number) as [number, number];
    return { left: x, right: x + width };
  });
  const start = line[0]!.right;
  const end = line.at(-1)!.left;
  const question = typed.textContent;
  const words = intoWords(reply);

  let spots: Record<'away' | 'first' | 'last' | 'ask' | 'aside' | 'link', Spot>;
  let turns = { line: 0, source: 0 };
  /** Null when that is not known, after a change of size. */
  let isFollowed: boolean | null = null;
  let isAnswered = false;
  /** What the pointer has pressed so far, of `PRESSED`. */
  let presses = -1;
  /** Whether the message is where it stays, and what waits for that. */
  let hasLanded = false;
  let landing = 0;
  /** How far it was drawn last. */
  let shown = -1;

  function measure() {
    // As it ends, so that nothing measured is on its way.
    set({ measures: true });
    strip.style.width = '';
    turns = { line: forLine(), source: forSource() };
    reader.scrollTo({ top: turns.line, behavior: 'instant' });
    const from = floor.getBoundingClientRect();
    const drawn = strip.getBoundingClientRect();
    const paper = strip.parentElement!.getBoundingClientRect();
    const phrase = middleOf(strip, floor);
    const link = middleOf(reply.querySelector('.app-link')!, floor);
    const first = { x: drawn.right - from.left, y: phrase.y };
    spots = {
      away: { x: first.x + paper.width * 0.16, y: first.y + paper.height * 0.22 },
      first,
      last: { x: drawn.left - from.left, y: phrase.y },
      ask: middleOf(ask, floor),
      link,
      aside: { x: link.x + 70, y: link.y + 90 },
    };
    const chipAt = middleOf(chip, floor);
    comeFrom(chip, phrase.x - chipAt.x, phrase.y - chipAt.y);
    comeFromBox(scene);
    set({ measures: false });
    isFollowed = null;
  }

  function draw(at: number) {
    shown = at;
    const { away, first, last, link, aside } = spots;
    const [comes, selects, reaches] = [
      between(at, AT.points),
      between(at, AT.selects),
      between(at, AT.reaches),
    ];
    point(
      pointer,
      at > AT.sends
        ? toward(aside, link, between(at, AT.links))
        : reaches > 0
          ? toward(last, spots.ask, reaches)
          : selects > 0
            ? toward(first, last, selects)
            : toward(away, first, comes),
    );

    // The words the pointer has passed.
    const reached = start + (end - start) * selects;
    const passed =
      selects === 0 ? [] : line.filter(({ right }, i) => i === 0 || right - 0.012 > reached);
    strip.style.width = `${passed.length === 0 ? 0 : (start - passed.at(-1)!.left) * 100}%`;

    const letters = Math.round(between(at, AT.writes, true) * question.length);
    // Going back, nothing is typed.
    if (letters > typed.textContent.length) hear('key', { from: scene });
    if (typed.textContent.length !== letters) typed.textContent = question.slice(0, letters);

    const isSent = at >= AT.sends;
    if (!isSent) {
      clearTimeout(landing);
      landing = 0;
      hasLanded = false;
    } else if (presses < 0) {
      // Drawn for the first time, so nothing is on its way.
      hasLanded = true;
    } else if (!hasLanded) {
      landing ||= window.setTimeout(() => {
        hasLanded = true;
        draw(shown);
      }, LANDS_MS);
    }
    const count = hasLanded ? Math.round(between(at, AT.answers, true) * words.length) : 0;
    words.forEach((word, i) => word.toggleAttribute('data-said', i < count));

    // Going back, nothing is pressed either.
    const now = PRESSED.filter((moment) => at >= moment).length;
    if (presses >= 0 && now > presses) {
      hear('click', { from: scene });
      if (now === 2) hear('send', { after: 0.09, from: scene });
    }
    presses = now;
    const isThinking = isSent && count === 0;
    const isWriting = at >= AT.asks && !isSent;
    const isPointing =
      (at > 0.004 && at < AT.asks + 0.025) || (at > AT.links[0] && at < AT.follows + 0.04);
    set({
      pointing: isPointing,
      picked: selects > 0 && !isSent,
      offered: at >= AT.offers && at < AT.asks + 0.015,
      pressed: at >= AT.asks - 0.012 && at < AT.asks + 0.015,
      writing: isWriting,
      ready: letters > 0 && !isSent,
      sent: isSent,
      thinking: isThinking,
      clicking: at >= AT.follows - 0.012 && at < AT.follows + 0.015,
      followed: at >= AT.follows,
    });
    logo?.toggleAttribute('data-thinks', isThinking);
    const isAnswering = count > 0 && count < words.length;
    gaze(logo, isPointing ? pointer : isWriting ? box : isAnswering ? reply : null);
    if (isAnswered !== (count === words.length)) {
      isAnswered = !isAnswered;
      if (isAnswered && logo) void react(logo, 'aha');
    }
    if (isFollowed !== at >= AT.follows) {
      const behavior = isFollowed === null ? 'instant' : 'smooth';
      if (isFollowed === false) hear('page', { after: 0.12, from: scene });
      isFollowed = at >= AT.follows;
      reader.scrollTo({ top: isFollowed ? turns.source : turns.line, behavior });
    }
  }

  set({ acts: true });
  measure();
  follow(scene, { measure, draw, end: AT.follows });
  void document.fonts.ready.then(() => {
    measure();
    // Not before it was drawn at all: somebody may have come back to it when it was over.
    if (shown >= 0) draw(shown);
  });
}
