import { react } from './marks.ts';
import { hear } from './sound.ts';
import {
  between,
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

/** When each thing happens, from 0 to 1. Three times something is asked, drawn and answered. */
const TURNS = [
  { writes: [0.02, 0.11], sends: 0.125, draws: 0.165, answers: [0.25, 0.36] },
  { writes: [0.385, 0.43], sends: 0.445, draws: 0.48, answers: [0.57, 0.69] },
  { writes: [0.89, 0.915], sends: 0.925, draws: 0.94, answers: [0.95, 0.98] },
] as const;
/** Before the last of them, the pointer goes to the pen, takes it, and writes on the paper. */
const PEN = {
  reaches: [0.7, 0.73],
  takes: 0.738,
  goes: [0.746, 0.766],
  lines: [
    [0.766, 0.81],
    [0.824, 0.848],
    [0.86, 0.88],
  ],
} as const;
const END = 0.99;

/** Plays how Fairuz draws on somebody's work, and how they put it right. It is only looked at. */
export function work(scene: HTMLElement): void {
  const part = partsOf(scene);
  const scroll = part('scroll');
  if (scene.dataset['plays'] === undefined) {
    scroll.scrollTop = scroll.scrollHeight;
    return;
  }

  const set = marks(scene);
  const logo = paintedMark(scene);
  const [floor, pointer, box, typed, paper] = [
    part('floor'),
    part('pointer'),
    part('box'),
    part('typed'),
    part('paper'),
  ];
  const pen = scene.querySelector('.app-tools > .app-icon:last-child')!;
  const lines = PEN.lines.map((_, i) => part(`line-${i}`));
  const turns = TURNS.map((when, i) => {
    const el = part(`turn-${i}`);
    return {
      ...when,
      el,
      message: el.querySelector('.app-said')!.textContent!.trim(),
      drawing: part(`drew-${i}`),
      words: intoWords(part(`reply-${i}`)),
      /** Whether the message is where it stays, and what waits for that. */
      hasLanded: false,
      landing: 0,
      said: 0,
    };
  });

  let away: Spot;
  let tool: Spot;
  /** Where each line begins and ends. */
  let rows: [from: Spot, to: Spot][] = [];
  /** How far it was drawn last, and what was pressed by then. */
  let shown = -1;
  let presses = -1;
  let scrolled = 0;
  let isDone = false;

  function measure() {
    // As it ends, so that nothing measured is on its way.
    set({ measures: true });
    const from = floor.getBoundingClientRect();
    rows = lines.map((line) => {
      const { left, right, top, height } = line.getBoundingClientRect();
      const y = top - from.top + height * 0.74;
      return [
        { x: left - from.left + 8, y },
        { x: right - from.left, y },
      ];
    });
    const [first] = rows[0]!;
    away = { x: first.x - 30, y: first.y + 60 };
    // A small window has no room for the pen, and then it is simply there.
    tool = pen.getBoundingClientRect().width > 0 ? middleOf(pen, floor) : away;
    comeFromBox(scene);
    set({ measures: false });
  }

  /** Where the pointer is on its way to the pen, and along what it writes. */
  function pointsAt(at: number, spans: number[]): Spot {
    if (at < PEN.goes[0]) return toward(away, tool, between(at, PEN.reaches));
    if (at < PEN.goes[1]) return toward(tool, rows[0]![0], between(at, PEN.goes));
    const row = Math.max(
      0,
      spans.findLastIndex((span) => span > 0),
    );
    const next = PEN.lines[row + 1];
    // Between two lines it goes on to the next one.
    if (spans[row] === 1 && next) {
      return toward(rows[row]![1], rows[row + 1]![0], between(at, [PEN.lines[row]![1], next[0]]));
    }
    return toward(...rows[row]!, spans[row]!);
  }

  function draw(at: number) {
    shown = at;
    const sent = turns.filter(({ sends }) => at >= sends).length;
    const next = turns[sent];
    const letters = next ? Math.round(between(at, next.writes, true) * next.message.length) : 0;
    const written = next?.message.slice(0, letters) ?? '';
    // Going back, nothing is typed or pressed.
    if (written.length > typed.textContent!.length) hear('key', { from: scene });
    if (typed.textContent !== written) typed.textContent = written;
    const now = sent + Number(at >= PEN.takes);
    if (presses >= 0 && now > presses) {
      hear(at >= PEN.takes && sent === 2 ? 'click' : 'send', { from: scene });
    }

    for (const turn of turns) {
      const isSent = at >= turn.sends;
      if (!isSent) {
        clearTimeout(turn.landing);
        turn.landing = 0;
        turn.hasLanded = false;
      } else if (presses < 0) {
        // Drawn for the first time, so nothing is on its way.
        turn.hasLanded = true;
      } else if (!turn.hasLanded) {
        turn.landing ||= window.setTimeout(() => {
          turn.hasLanded = true;
          draw(shown);
        }, LANDS_MS);
      }
      const draws = turn.hasLanded && at >= turn.draws;
      turn.el.toggleAttribute('data-there', isSent);
      turn.el.toggleAttribute('data-stepped', draws);
      turn.el.toggleAttribute('data-waits', isSent && !draws);
      turn.drawing.toggleAttribute('data-draws', draws);
      turn.said = turn.hasLanded
        ? Math.round(between(at, turn.answers, true) * turn.words.length)
        : 0;
      turn.words.forEach((word, i) => word.toggleAttribute('data-said', i < turn.said));
    }
    presses = now;
    const drew = turns.filter(({ drawing }) => drawing.hasAttribute('data-draws')).length;
    scene.dataset['drew'] = String(drew);

    // As in the app, what is new is in sight.
    const last = turns[Math.max(0, sent - 1)]!;
    const newest = last.words[last.said - 1] ?? last.el.querySelector('.app-step')!;
    const under = newest.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom;
    const top = sent === 0 ? 0 : Math.max(0, under + scroll.scrollTop + 14);
    if (Math.abs(top - scrolled) > 2) {
      scrolled = top;
      scroll.scrollTo({ top, behavior: 'smooth' });
    }

    const spans = PEN.lines.map((span) => between(at, span));
    lines.forEach((line, i) => {
      line.style.clipPath = `inset(-10% ${(1 - spans[i]!) * 100}% -10% 0)`;
    });
    point(pointer, pointsAt(at, spans));

    const isPointing = at > PEN.reaches[0] - 0.008 && at < PEN.lines[2][1] + 0.008;
    const isWriting = next !== undefined && at >= next.writes[0] - 0.01;
    set({
      pointing: isPointing,
      pressed: at >= PEN.takes - 0.01 && at < PEN.takes + 0.01,
      writing: isWriting,
      ready: isWriting && letters > 0,
      sent: sent > 0,
      pen: at >= PEN.takes && sent < 3,
    });
    logo?.toggleAttribute('data-thinks', sent > drew);
    const answering = turns.find(({ said, words }) => said > 0 && said < words.length);
    const looksAtPaper = drew > 0 && at < PEN.reaches[0];
    gaze(
      logo,
      isPointing ? pointer : isWriting ? box : (answering?.el ?? (looksAtPaper ? paper : null)),
    );
    const { said, words } = turns[2]!;
    if (isDone !== (said === words.length)) {
      isDone = !isDone;
      if (isDone && logo) void react(logo, 'celebrate');
    }
  }

  set({ acts: true });
  measure();
  follow(scene, { measure, draw, end: END });
  void document.fonts.ready.then(() => {
    measure();
    if (shown >= 0) draw(shown);
  });
}
