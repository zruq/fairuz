import { between, intoWords, marks, partsOf, track } from './scene.ts';

/** When each thing happens. A step is from one whole number to the next, in the order of the page. */
const AT = {
  /** The pages are turned to the line, and Fairuz has looked through them. */
  turns: [0.05, 1],
  begins: 0.62,
  marks: [1.2, 1.75],
  writes: 2.02,
  types: [2.06, 2.36],
  sends: 2.44,
  searches: 3.1,
  answers: [3.45, 3.9],
  closes: 4.12,
} as const;
/** In a step, when what goes out leaves the window and when it is on the wall. */
const GOES: Record<string, readonly [number, number]> = {
  starts: [0.05, 0.5],
  asks: [0.5, 0.82],
  searches: [0.12, 0.5],
};
/** Where the line stands in the book, of its height. */
const LINE_AT = 0.74;

/**
 * Plays somebody with a book and what goes out meanwhile, by how far they have scrolled. Unlike the
 * scenes of the first page it stays as long as it is: what stands in a step is there to be read
 * again, and is gone when the next one comes.
 */
export function tellPrivacy(room: HTMLElement): void {
  const part = partsOf(room);
  const set = marks(room);
  const steps = [...room.querySelectorAll<HTMLElement>('.step')];
  const [stage, reader, mark, typed] = [part('stage'), part('reader'), part('mark'), part('typed')];
  const page = mark.parentElement!;
  /** How far the pages are turned for the line. */
  let turned = 0;
  const measure = () => {
    const line = page.offsetTop + mark.offsetTop + mark.offsetHeight;
    turned = Math.min(
      reader.scrollHeight - reader.clientHeight,
      line - reader.clientHeight * LINE_AT,
    );
  };
  // With reduced motion all of it stands there, open at the line.
  if (room.dataset['plays'] === undefined) {
    new ResizeObserver(() => {
      measure();
      reader.scrollTop = turned;
    }).observe(reader);
    return;
  }

  const question = typed.textContent;
  const words = intoWords(part('reply'));
  const draw = (share: number) => {
    const at = share * steps.length;
    const now = Math.min(steps.length - 1, Math.floor(at));
    steps.forEach((step, i) => {
      step.dataset['is'] = i < now ? 'past' : i > now ? 'ahead' : 'now';
      const goes = GOES[step.dataset['step']!];
      if (goes) step.style.setProperty('--out', between(at - i, goes).toFixed(3));
    });
    reader.scrollTop = turned * between(at, AT.turns);
    room.style.setProperty('--marked', between(at, AT.marks, true).toFixed(3));
    const letters = Math.round(between(at, AT.types, true) * question.length);
    if (typed.textContent.length !== letters) typed.textContent = question.slice(0, letters);
    const said = Math.round(between(at, AT.answers, true) * words.length);
    words.forEach((word, i) => word.toggleAttribute('data-said', i < said));
    set({
      turned: reader.scrollTop + reader.clientHeight / 2 >= page.offsetTop,
      begun: at >= AT.begins,
      asks: at >= AT.writes,
      writes: at >= AT.writes && at < AT.sends,
      sent: at >= AT.sends,
      searched: at >= AT.searches,
      answers: said > 0,
      closed: at >= AT.closes,
    });
  };
  track(
    stage,
    () => {
      const { top, height } = room.getBoundingClientRect();
      return Math.min(1, Math.max(0, -top / Math.max(1, height - stage.offsetHeight)));
    },
    { measure, draw },
  );
}
