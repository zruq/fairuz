import { BEGINS, GOES, PAINTED, PLACES, STAYS, type View } from '../tower.ts';
import { partsOf } from './scene.ts';

/** How long it takes to catch up with the wheel, which moves in steps. */
const EASE_MS = 130;
/** From one place straight to another, when somebody picks it. */
const FLIES_MS = 1300;

/** The words stand beside the painting, as in `take-part.css`. */
const BESIDE = '(min-width: 980px) and (min-aspect-ratio: 23/20)';
/** Otherwise: where the top of a place is when one leaves for it and when one is there, in screens. */
const COMES_UP = [0.94, 0.5] as const;

const VIEWS = Object.values(PLACES).map(({ view }) => view as View);
const LAST = VIEWS.length;
const LONG = BEGINS + LAST * (GOES + STAYS);
/** When somebody is at a place, and when they leave it, from 0 to 1. The first is the whole tower. */
const comesTo = (place: number) =>
  place === 0 ? 0 : (BEGINS + place * GOES + (place - 1) * STAYS) / LONG;
const leaves = (place: number) => (place === 0 ? BEGINS / LONG : comesTo(place) + STAYS / LONG);

const mix = (from: number, to: number, t: number) => from + (to - from) * t;
/** Slow at both ends, and without a jolt. */
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** On the way from one view to another, which leads a little away from the painting when it is far. */
function between(from: View, to: View, t: number): View {
  const far = Math.hypot(to[0] - from[0], to[1] - from[1]) / Math.min(from[2], to[2]);
  const back = 1 + Math.min(0.75, far * 0.32) * 4 * t * (1 - t);
  const width = Math.exp(mix(Math.log(from[2]), Math.log(to[2]), t));
  // Going closer, where one goes must not run out of sight before one is there.
  const isCloser = from[2] / to[2] > 1.5;
  const moved = isCloser ? (from[2] - width) / (from[2] - to[2]) : t;
  return [mix(from[0], to[0], moved), mix(from[1], to[1], moved), width * (isCloser ? 1 : back)];
}

export function tower(room: HTMLElement): void {
  const part = partsOf(room);
  const [stage, view, plane] = [part('stage'), part('view'), part('plane')];
  const places = [...room.querySelectorAll<HTMLElement>('.place')];
  const floors = [...room.querySelectorAll<HTMLAnchorElement>('.floors a')];
  const closes = [...room.querySelectorAll<HTMLElement>('.tower-close')];
  const isStill = matchMedia('(prefers-reduced-motion: reduce)');
  const isBeside = matchMedia(BESIDE);

  let [wide, high] = [1, 1];
  /** All of a place is seen in a low window too. */
  const viewOf = (place: number): View => {
    if (place === 0) return [PAINTED.width / 2, PAINTED.height / 2, PAINTED.width];
    const [x, y, width] = VIEWS[place - 1]!;
    return [x, y, width * Math.max(1, Math.min(1.5, wide / high / 1.17))];
  };
  /** Which place it is, what is seen, and which words stand beside it. */
  const at = (share: number): { seen: View; words: number } => {
    let place = 0;
    while (place < LAST && share >= comesTo(place + 1)) place++;
    const from = leaves(place);
    const t = place === LAST ? 0 : Math.max(0, (share - from) / (comesTo(place + 1) - from));
    const words = t > 0.45 ? place + 1 : place;
    if (t === 0 || isStill.matches) return { seen: viewOf(words), words };
    return { seen: between(viewOf(place), viewOf(place + 1), smooth(t)), words };
  };

  let now = viewOf(0);
  const look = (seen: View) => {
    now = seen;
    // Never further away than the painting goes, and never past its edge.
    const width = Math.min(seen[2], PAINTED.width, (PAINTED.height * wide) / high);
    const height = (width * high) / wide;
    const left = Math.min(PAINTED.width - width, Math.max(0, seen[0] - width / 2));
    const top = Math.min(PAINTED.height - height, Math.max(0, seen[1] - height / 2));
    const scale = wide / width;
    const drawn = plane.offsetWidth / PAINTED.width;
    plane.style.transform = `translate(${-left * scale}px, ${-top * scale}px) scale(${scale / drawn})`;
  };

  let here = 0;
  const show = (words: number) => {
    // What is sharp is there before somebody is.
    closes.forEach((close, i) => {
      if (Math.abs(i + 1 - words) <= 1) close.toggleAttribute('data-near', true);
    });
    if (words === here) return;
    here = words;
    places.forEach((place, i) => place.toggleAttribute('data-here', i === words));
    const { id, style } = places[words]!;
    for (const floor of floors) {
      if (id && floor.hash === `#${id}`) floor.setAttribute('aria-current', 'true');
      else floor.removeAttribute('aria-current');
    }
    for (const name of ['--wall', '--ink']) {
      stage.style.setProperty(name, style.getPropertyValue(name));
    }
  };

  const length = () => Math.max(1, room.offsetHeight - stage.offsetHeight);
  /** On a small screen the words go by under the painting: a place comes up from below. */
  const passing = () => {
    let share = 0;
    for (let place = 1; place <= LAST; place++) {
      const top = places[place]!.getBoundingClientRect().top / innerHeight;
      const t = Math.min(1, (COMES_UP[0] - top) / (COMES_UP[0] - COMES_UP[1]));
      if (t <= 0) break;
      share = mix(leaves(place - 1), comesTo(place), t);
    }
    return share;
  };
  const target = () =>
    isBeside.matches
      ? Math.min(1, Math.max(0, -room.getBoundingClientRect().top / length()))
      : passing();
  let shown = 0;
  let frame = 0;
  let before = 0;
  /** Straight to another place, and not past all those between them. */
  let flight: { from: View; since: number } | null = null;
  const step = (time: number) => {
    const passed = Math.min(64, time - before);
    before = time;
    const wanted = target();
    if (flight) {
      shown = wanted;
      const t = Math.min(1, (time - flight.since) / FLIES_MS);
      const { seen, words } = at(shown);
      look(between(flight.from, seen, smooth(t)));
      show(words);
      if (t === 1) flight = null;
    } else {
      shown += (wanted - shown) * (1 - Math.exp(-passed / EASE_MS));
      if (Math.abs(wanted - shown) < 0.0002) shown = wanted;
      const { seen, words } = at(shown);
      look(seen);
      show(words);
    }
    frame = flight || shown !== wanted ? requestAnimationFrame(step) : 0;
  };
  const wake = () => {
    if (frame) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  };

  const go = (id: string, flies: boolean) => {
    const place = places.findIndex((each) => each.id === id);
    if (place < 1) return;
    if (isBeside.matches) {
      const share = comesTo(place) + (place === LAST ? 0 : (STAYS * 0.4) / LONG);
      const top = scrollY + room.getBoundingClientRect().top + share * length();
      scrollTo({ top, behavior: 'instant' });
    } else {
      places[place]!.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    if (flies && !isStill.matches) flight = { from: now, since: performance.now() };
    else shown = target();
    wake();
  };
  for (const floor of floors) {
    floor.onclick = (e) => {
      e.preventDefault();
      const id = floor.hash.slice(1);
      go(id, true);
      history.replaceState(history.state, '', floor.hash);
      // The next key goes on in its words.
      places.find((place) => place.id === id)!.focus({ preventScroll: true });
    };
  }
  // With the keys, somebody can come to a link in words that are not seen yet.
  room.addEventListener('focusin', ({ target: to }) => {
    const place = (to as Element).closest<HTMLElement>('.place');
    if (!isBeside.matches || !place) return;
    if (place.id && place !== places[at(target()).words]) go(place.id, true);
  });
  addEventListener('hashchange', () => go(location.hash.slice(1), true));

  for (const picture of room.querySelectorAll<HTMLImageElement>('.tower-close img')) {
    // Unpacked before it is seen, or the painting would stop for a moment.
    const isThere = () =>
      void picture
        .decode()
        .catch(() => {})
        .then(() => picture.toggleAttribute('data-there', true));
    if (picture.complete && picture.naturalWidth > 0) isThere();
    else picture.addEventListener('load', isThere, { once: true });
  }
  new ResizeObserver(() => {
    [wide, high] = [view.offsetWidth, view.offsetHeight];
    const { seen, words } = at(shown);
    look(seen);
    show(words);
    wake();
  }).observe(view);
  [wide, high] = [view.offsetWidth, view.offsetHeight];
  room.toggleAttribute('data-moves', true);
  // From the menu of languages, for example. Whoever comes back is where they were.
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (location.hash && visit?.type === 'navigate') go(location.hash.slice(1), false);
  shown = target();
  addEventListener('scroll', wake, { passive: true });
  wake();
}
