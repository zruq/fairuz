import { react } from './marks.ts';
import {
  between,
  follow,
  gaze,
  isForBrowser,
  isRtl,
  marks,
  middleOf,
  paintedMark,
  partsOf,
  point,
  type Spot,
  toward,
} from './scene.ts';
import { hear } from './sound.ts';

/** When each thing happens to the first question, from 0 to 1. */
const AT = {
  /** The pointer comes in, and goes to the hint, which may be further down. */
  comes: [0.02, 0.14],
  hints: 0.17,
  /** Time to read it. Then it goes to the answer, and on to the button that checks it. */
  chooses: [0.38, 0.5],
  picks: 0.53,
  goes: [0.57, 0.66],
  checks: 0.69,
  /** The second question comes up, and is somebody else's. */
  hands: 0.88,
} as const;

/** Around a card, in pixels. */
const GAP = 16;
/** Of each question. */
const HINTS = 2;

/** What has been done with a question. */
interface State {
  hints: number;
  /** The place of the choice, or -1. */
  picked: number;
  /** The place of how sure they are, or -1. */
  sure: number;
  isChecked: boolean;
}

export function quiz(scene: HTMLElement): void {
  const part = partsOf(scene);
  const set = marks(scene);
  const logo = paintedMark(scene);
  const [floor, sheet, pointer, count, tools] = [
    part('floor'),
    part('sheet'),
    part('pointer'),
    part('count'),
    part('tools'),
  ];
  /** On the cover, the way to each question. */
  const numbers = [...tools.querySelectorAll('button')];

  const questions = [...scene.querySelectorAll<HTMLElement>('.question')].map((el) => ({
    el,
    right: Number(el.dataset['answer']),
    choices: [...el.querySelectorAll<HTMLButtonElement>('.choice')],
    levels: [...el.querySelectorAll<HTMLButtonElement>('.sure button')],
    hint: el.querySelector<HTMLElement>('[data-does=hint]')!,
    check: el.querySelector<HTMLElement>('[data-does=check]')!,
    outcome: el.querySelector<HTMLElement>('.outcome')!,
    state: { hints: 0, picked: -1, sure: -1, isChecked: false } as State,
  }));
  type Question = (typeof questions)[number];

  function show(question: Question, next: Partial<State>) {
    const { el, choices, levels, hint, right } = question;
    const state = Object.assign(question.state, next);
    el.dataset['hints'] = String(state.hints);
    // Once all are shown it stays, so that nothing slides under the pointer.
    hint.ariaDisabled = String(state.hints === HINTS);
    el.toggleAttribute('data-picked', state.picked >= 0);
    el.toggleAttribute('data-sure', state.sure >= 0);
    el.toggleAttribute('data-checked', state.isChecked);
    levels.forEach((level, i) => {
      level.ariaPressed = String(i === state.sure);
      level.disabled = state.isChecked;
    });
    el.toggleAttribute('data-correct', state.isChecked && state.picked === right);
    choices.forEach((choice, i) => {
      const isPicked = i === state.picked;
      choice.ariaChecked = String(isPicked);
      choice.ariaDisabled = String(state.isChecked);
      choice.tabIndex = i === Math.max(0, state.picked) ? 0 : -1;
      choice.toggleAttribute('data-right', state.isChecked && i === right);
      choice.toggleAttribute('data-wrong', state.isChecked && isPicked && i !== right);
    });
    const answered = questions.filter(({ state: { picked } }) => picked >= 0).length;
    [...count.children].forEach((each, i) => each.toggleAttribute('data-now', i === answered));
    numbers.forEach((each, i) => {
      each.toggleAttribute('data-done', questions[i]!.state.picked >= 0);
    });
  }

  const goTo = (top: number, isSmooth = true) =>
    sheet.scrollTo({ top, behavior: isSmooth ? 'smooth' : 'instant' });
  /** Down to a question, under the tools of the cover, which stay at the top. */
  const toStart = ({ el }: Question) => el.offsetTop - tools.offsetHeight - GAP;
  /** Far enough down to see the end of a question. */
  const toEnd = ({ el }: Question) =>
    Math.max(0, el.offsetTop + el.offsetHeight + GAP - sheet.clientHeight);

  const [first, second] = questions as [Question, Question];
  const plays = scene.dataset['plays'] !== undefined;
  // Where nothing plays, the first question is answered already.
  if (!plays) show(first, { hints: 1, picked: first.right, isChecked: true });
  show(second, {});

  /* As it plays --------------------------------------------------------------------------------- */

  /** The logo says that the second one is theirs. */
  function offer(isTheirs: boolean) {
    if (isTheirs && scene.dataset['yours'] === undefined) hear('says', { from: scene });
    set({ yours: isTheirs });
  }

  /** How many of those moments have been. Not known at first, and after a change of size. */
  let reached = -1;
  function draw(at: number) {
    const moments = [AT.comes[0], AT.hints, AT.picks, AT.checks, AT.hands];
    const now = moments.filter((moment) => at >= moment).length;
    if (now !== reached) {
      const isPlaying = reached >= 0;
      show(first, {
        hints: now >= 2 ? 1 : 0,
        picked: now >= 3 ? first.right : -1,
        isChecked: now >= 4,
      });
      if (isPlaying && now > reached && now > 1 && now < 5) {
        hear(now === 2 ? 'note' : 'tap', { from: scene });
      }
      if (now === 4 && reached === 3 && logo) void react(logo, 'celebrate');
      reached = now;
      const top = now === 0 ? 0 : now === 5 ? toStart(second) : toEnd(first);
      goTo(top, isPlaying);
    }
    const isPointing = at > AT.comes[0] && at < AT.checks + 0.05;
    set({
      pointing: isPointing,
      pressed: [AT.hints, AT.checks].some((moment) => at >= moment - 0.015 && at < moment),
    });
    // Where they are now: the sheet may be moving under the pointer.
    const [hint, choice, check] = [
      middleOf(first.hint, floor),
      middleOf(first.choices[first.right]!.firstElementChild!, floor),
      middleOf(first.check, floor),
    ];
    const away: Spot = { x: hint.x + 60, y: hint.y + 130 };
    const [comes, chooses, goes] = [AT.comes, AT.chooses, AT.goes].map((span) => between(at, span));
    // On its words, which are after its letter.
    const onChoice = { x: choice.x + (isRtl() ? -40 : 40), y: choice.y + 6 };
    point(
      pointer,
      goes! > 0
        ? toward(onChoice, check, goes!)
        : chooses! > 0
          ? toward(hint, onChoice, chooses!)
          : toward(away, hint, comes!),
    );
    offer(at >= AT.hands);
    gaze(logo, isPointing ? pointer : null);
  }

  /* As somebody uses it --------------------------------------------------------------------------- */

  let unfollow: (() => void) | null = null;
  let isTaken = false;
  /** From now on it does what they do, from where it was. */
  function take() {
    if (isTaken) return;
    isTaken = true;
    unfollow?.();
    set({ pointing: false, pressed: false, taken: true });
    gaze(logo, null);
    offerSecond();
  }
  /** Once the first question is out of the way. */
  const offerSecond = () => offer(first.state.isChecked && !second.state.isChecked);

  function pick(question: Question, choice: number) {
    if (question.state.isChecked) return;
    if (question.state.picked !== choice) hear('tap');
    take();
    show(question, { picked: choice });
    goTo(Math.max(sheet.scrollTop, toEnd(question)));
  }

  for (const question of questions) {
    const { el, choices, levels, right } = question;
    choices.forEach((choice, i) => choice.addEventListener('click', () => pick(question, i)));
    levels.forEach((level, i) => {
      level.addEventListener('click', () => {
        hear('tap');
        show(question, { sure: question.state.sure === i ? -1 : i });
      });
    });
    el.addEventListener('keydown', (e) => {
      const from = choices.indexOf(e.target as HTMLButtonElement);
      const forward = isRtl() ? -1 : 1;
      const step = { ArrowDown: 1, ArrowRight: forward, ArrowUp: -1, ArrowLeft: -forward }[e.key];
      if (from < 0 || !step || isForBrowser(e) || question.state.isChecked) return;
      e.preventDefault();
      const to = (from + step + choices.length) % choices.length;
      pick(question, to);
      choices[to]!.focus();
    });
    el.addEventListener('click', (e) => {
      const does = (e.target as Element).closest<HTMLElement>('[data-does]')?.dataset['does'];
      if (!does) return;
      take();
      const { hints, picked } = question.state;
      if (does === 'hint') {
        if (hints < HINTS) hear('note');
        show(question, { hints: Math.min(HINTS, hints + 1) });
      } else {
        hear('tap');
        show(question, { isChecked: true });
        offerSecond();
        // The button is gone, and the keyboard goes on with what came of it.
        question.outcome.focus({ preventScroll: true });
        if (logo && picked === right) void react(logo, 'celebrate');
      }
      goTo(Math.max(sheet.scrollTop, toEnd(question)));
    });
  }
  numbers.forEach((number, i) => {
    number.addEventListener('click', () => {
      hear('tap');
      take();
      goTo(i === 0 ? 0 : toStart(questions[i]!));
    });
  });
  // Over the window the wheel moves the website, until somebody has clicked in it. A finger that
  // comes down may only want to scroll.
  part('window').addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    take();
    set({ engaged: true });
  });
  part('window').addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') set({ engaged: false });
  });

  if (!plays) take();
  else unfollow = follow(scene, { measure: () => (reached = -1), draw, end: AT.hands });
}
