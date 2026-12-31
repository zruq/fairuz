import { ALL, termsOn } from '../book/arm.ts';
import { drawMonth } from './calendar.ts';
import { fill, formatOf, nearFrom, WEEK } from './plan-words.ts';
import { buttonOf, gaze, isRtl, marks, paintedMark, partsOf, tell } from './scene.ts';
import {
  addDays,
  dayOf,
  daysBetween,
  daysOf,
  move,
  type Plan,
  type Planned,
  schedule,
} from './schedule.ts';
import { hear } from './sound.ts';

/** What `app.plan` in the text of the site says about a change, with places to fill in. */
type Words = Record<
  | 'moved'
  | 'later'
  | 'time'
  | 'days'
  | 'nowOut'
  | 'nowIn'
  | 'more'
  | 'lacks'
  | 'perWeek'
  | 'last'
  | 'longer'
  | 'everyDay'
  | 'onDays'
  | 'options'
  | 'today'
  | 'tomorrow'
  | 'isDone'
  | 'asks'
  | 'name'
  | 'examOn',
  string
> & {
  /** That everything fits, by the number of days it is on. */
  fits: string[];
  /** The times that can be picked, in minutes. */
  choices: number[];
};

const together = (...said: (string | false)[]) => said.filter(Boolean).join(' ');

const minutesOn = (items: readonly Planned[], day: string) =>
  items.reduce((sum, { date, minutes }) => sum + (date === day ? minutes : 0), 0);

/** So many names stand in a list, and then how many more there are. */
const MOST_NAMES = 3;
/** From the tools of the plan down: a day that begins above this is the one they are at. */
const LINE = 24;
/** Between what hangs from a button and that button, and around it. */
const HANGS = 5;
/** Until everything in the plan has come, when it opens. */
const OPENS_MS = 1600;

const isReduced = matchMedia('(prefers-reduced-motion: reduce)');

/** When each thing happens, from 0 to 1. */
const AT = {
  /** The message is written and sent. */
  writes: 0.01,
  types: [0.02, 0.35],
  sends: 0.39,
  thinks: 0.44,
  made: 0.56,
  answers: [0.59, 0.74],
  offers: 0.78,
  /** The pointer goes to what was made, and opens it. */
  goes: [0.81, 0.91],
  presses: 0.94,
  opens: 0.97,
} as const;

/** A plan that comes about in a chat, and can then be used. */
export function plans(scene: HTMLElement): void {
  const part = partsOf(scene);
  const set = marks(scene);
  const logo = paintedMark(scene);
  use(scene);
  if (scene.dataset['plays'] === undefined) return tell(scene, null);

  set({ tells: true });
  tell(scene, {
    at: AT,
    show() {
      set({ tells: false, opening: true });
      setTimeout(() => set({ opening: false }), OPENS_MS);
      gaze(logo, part('made'));
      setTimeout(() => gaze(logo, null), 2500);
    },
  });
}

/** The plan by itself. */
function use(room: HTMLElement): void {
  const part = partsOf(room);
  const page = part('page');
  const say = JSON.parse(page.dataset['words']!) as Words;
  const format = formatOf(document.documentElement.lang);
  const [list, tools, menu, news] = [part('days'), part('tools'), part('menu'), part('news')];
  const [options, when] = [part('options'), part('when')];
  const out = part('out');
  const rows = new Map(
    [...list.querySelectorAll<HTMLElement>('.plan-item')].map((el) => [el.dataset['item']!, el]),
  );
  const nameOf = (id: string) => rows.get(id)!.querySelector('.plan-name')!.textContent;

  const terms = termsOn(dayOf(new Date()));
  const { today, exam } = terms;
  let plan: Plan = schedule({ ...terms, items: ALL });
  const dayName = (day: string) =>
    day === today ? say.today : day === addDays(today, 1) ? say.tomorrow : format.day(day);

  // The page was built on another day than somebody looks at it.
  const days = new Map(
    [...list.querySelectorAll<HTMLElement>('.plan-day')].map((el, i) => {
      const day = addDays(today, i);
      el.toggleAttribute('data-far', i >= nearFrom(today));
      el.querySelector('h3 > span')!.textContent = dayName(day);
      if (day === exam) el.lastElementChild!.append(list.querySelector('.plan-exam')!);
      return [day, el];
    }),
  );
  const onDay = { day: format.monthDay(exam) };
  part('said').textContent = fill(say.asks, onDay);
  for (const el of room.querySelectorAll(
    '.app-offer b, .plans-tab + .app-tab > span, .plans-plan .item-title',
  )) {
    el.textContent = fill(say.name, onDay);
  }
  options.ariaLabel = fill(say.options, { title: fill(say.name, onDay) });
  part('exam-on').textContent = fill(say.examOn, { day: format.day(exam) });
  // It is 17 to 20 days, which have the same words in every language.
  part('left').textContent = part('left').textContent.replace(/\d+/, `${daysBetween(today, exam)}`);

  /** The one somebody opened. Else the next thing to do is open. */
  let picked: string | null = null;
  let before: { plan: Plan; picked: string | null } | null = null;
  /** Where something was before it was ticked off, which puts it on today. */
  const was = new Map<string, string | null>();

  /** What is on its way to its new place. */
  let slides: Animation[] = [];

  const itemOf = (id: string) => plan.items.find((item) => item.id === id)!;
  const names = (items: readonly Planned[]) => {
    const all = items.map(({ id }) => nameOf(id));
    const rest = all.length - MOST_NAMES;
    // One more name is as short as saying that there is one.
    if (rest < 2) return format.list(all);
    return `${format.list(all.slice(0, MOST_NAMES))} ${fill(say.more, { count: String(rest) })}`;
  };

  const timeText = ({ minutes, weekdays }: Pick<Plan, 'minutes' | 'weekdays'>) => {
    const time = format.duration(minutes);
    return weekdays.length === WEEK.length
      ? fill(say.everyDay, { time })
      : fill(say.onDays, { time, days: format.weekdays(weekdays) });
  };

  /** Everything where the plan has it now. What moves goes there, unless nobody has seen it yet. */
  function draw(isFirst = false) {
    const moving = [...list.querySelectorAll<HTMLElement>('.plan-item, h3')];
    const from = new Map(moving.map((el) => [el, el.getBoundingClientRect().top]));
    const focused = document.activeElement as HTMLElement | null;

    const next = plan.items
      .filter(({ date, isDone }) => date && !isDone)
      .toSorted((a, b) => a.date!.localeCompare(b.date!))[0];
    const open = picked ?? next?.id;
    for (const [day, el] of days) {
      const here = plan.items.filter(({ date }) => date === day);
      fillWith(el.querySelector('ul')!, here);
      el.hidden = here.length === 0 && day !== today && day !== exam;
      const none = el.querySelector<HTMLElement>('.plan-none');
      if (none) none.hidden = here.length > 0;
      const left = here.reduce((sum, { minutes, isDone }) => sum + (isDone ? 0 : minutes), 0);
      el.querySelector('.plan-sum')!.textContent =
        here.length < 2 || el.hasAttribute('data-far')
          ? ''
          : left > 0
            ? format.duration(left)
            : say.isDone;
    }
    const lacking = plan.items.filter(({ date }) => !date);
    fillWith(out.querySelector('ul')!, lacking);
    out.hidden = part('lacks').hidden = lacking.length === 0;
    part('lacks').firstElementChild!.textContent = fill(say.lacks, { names: names(lacking) });
    for (const { id, isDone } of plan.items) {
      const row = rows.get(id)!;
      row.toggleAttribute('data-done', isDone);
      row.toggleAttribute('data-open', id === open);
      row.querySelector('.plan-row')!.ariaExpanded = String(id === open);
    }
    part('study-time').textContent = timeText(plan);
    if (focused && focused !== document.activeElement && focused.offsetParent) {
      focused.focus({ preventScroll: true });
    }
    look();

    slides = [];
    if (isReduced.matches || isFirst) return;
    for (const el of moving) {
      const [old, now] = [from.get(el)!, el.getBoundingClientRect().top];
      // What was or is out of sight has no height to come from.
      if (Math.abs(old - now) < 1 || !el.offsetParent || (old === 0 && now > 0)) continue;
      const start = { transform: `translateY(${old - now}px)` };
      const easing = 'cubic-bezier(0.3, 0.75, 0.2, 1)';
      slides.push(el.animate([start, { transform: 'none' }], { duration: 480, easing }));
    }
  }
  function fillWith(ul: Element, items: readonly Planned[]) {
    const wanted = items.map(({ id }) => rows.get(id)!);
    if (wanted.some((el, i) => ul.children[i] !== el) || ul.children.length !== wanted.length) {
      ul.append(...wanted);
    }
  }

  /** The keyboard goes on with a thing, wherever that is now, and it comes into sight. */
  function goOn(id: string, within?: string) {
    const row = rows.get(id)!;
    const isOpen = row.hasAttribute('data-open');
    const el = row.querySelector<HTMLElement>(
      (isOpen && within) || (isOpen ? '.plan-card' : '.plan-row'),
    )!;
    el.focus({ preventScroll: true });
    if (!el.matches(':focus-visible')) return;
    // Where it stands, however far it still has to slide.
    const { offsetTop, offsetHeight } = row;
    const { scrollTop, clientHeight } = list;
    const isUnder = offsetTop < scrollTop + tools.offsetHeight;
    if (!isUnder && offsetTop + offsetHeight <= scrollTop + clientHeight - 40) return;
    for (const slide of slides) slide.finish();
    list.scrollTo({ top: offsetTop - tools.offsetHeight - 40, behavior: 'instant' });
  }
  const behavior = () => (isReduced.matches ? 'instant' : 'smooth');
  const goTo = (el: HTMLElement) =>
    list.scrollTo({ top: el.offsetTop - tools.offsetHeight + 1, behavior: behavior() });

  /** Changes the plan, and says what came of it. */
  function change(to: Plan, words: string, sound: 'sort' | 'sheet' = 'sort') {
    hear(sound);
    before = { plan, picked };
    const [lost, found] = [
      to.items.filter((item) => !item.date && itemOf(item.id).date),
      to.items.filter((item) => item.date && !itemOf(item.id).date),
    ];
    plan = to;
    tellNews(
      together(
        words,
        lost.length > 0 && fill(say.nowOut, { names: names(lost) }),
        found.length > 0 && fill(say.nowIn, { names: names(found) }),
      ),
    );
    draw();
  }
  function tellNews(words: string | null) {
    news.hidden = !words;
    news.firstElementChild!.textContent = words;
  }

  const daysText = (weekdays: readonly number[]) =>
    format.list(
      WEEK.filter((day) => weekdays.includes(day)).map((day) => format.weekday(day, 'long')),
    );

  /* What hangs from a button -------------------------------------------------------------------- */

  let opened: { el: HTMLElement; by: HTMLElement } | null = null;
  /** How far the list was scrolled when it opened. */
  let scrolled = 0;
  /** `isAtEnd`: it ends where its button does, not begins there. */
  function open(el: HTMLElement, by: HTMLElement, isAtEnd = false) {
    close();
    hear('tap');
    opened = { el, by };
    by.ariaExpanded = 'true';
    // The list may still be on its way to what was opened. Firefox only stops for another place.
    scrolled = list.scrollTop;
    for (const top of [scrolled + (scrolled > 0 ? -1 : 1), scrolled]) {
      list.scrollTo({ top, behavior: 'instant' });
    }
    el.hidden = false;
    const [box, at] = [page.getBoundingClientRect(), by.getBoundingClientRect()];
    const [under, over] = [at.bottom - box.top + HANGS, at.top - box.top - el.offsetHeight - HANGS];
    const lowest = box.height - el.offsetHeight - HANGS;
    el.style.top = `${under <= lowest ? under : over >= HANGS ? over : Math.max(HANGS, lowest)}px`;
    const left = isRtl() === isAtEnd ? at.left : at.right - el.offsetWidth;
    const furthest = box.width - el.offsetWidth - 10;
    el.style.left = `${Math.max(8, Math.min(left - box.left, furthest))}px`;
  }
  function close(isBack = false) {
    if (!opened) return;
    const { el, by } = opened;
    opened = null;
    by.ariaExpanded = 'false';
    el.hidden = true;
    if (isBack) by.focus({ preventScroll: true });
  }
  const toggling = (by: HTMLElement, show: () => void) => () =>
    opened?.by === by ? close(true) : show();

  menu.addEventListener('keydown', (e) => {
    const all = [...menu.children] as HTMLElement[];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    all[(to + all.length) % all.length]!.focus();
    e.preventDefault();
  });
  page.addEventListener('keydown', (e) => {
    if (!opened || (e.key !== 'Escape' && (e.key !== 'Tab' || opened.by === when))) return;
    close(true);
    if (e.key === 'Escape') e.preventDefault();
  });
  document.addEventListener('pointerdown', ({ target }) => {
    if (opened && !Object.values(opened).some((el) => el.contains(target as Node))) close();
  });
  // The list also moves by itself, when less is in it.
  const leave = () => {
    if (opened && Math.abs(list.scrollTop - scrolled) > 6) close(true);
  };
  list.addEventListener('scroll', leave, { passive: true });

  /* Where in the plan they are, and the way to another day --------------------------------------- */

  /** The day they are at. */
  let here = today;
  /** They went there, and have not scrolled since. The last days never get to the top. */
  let isThere = false;
  const shownDays = () => [...days].filter(([, el]) => !el.hidden);
  function look() {
    const shown = shownDays();
    if (!isThere) {
      const line = tools.getBoundingClientRect().bottom + LINE;
      const at = shown.findLast(([, el]) => el.getBoundingClientRect().top <= line);
      here = (at ?? shown[0]!)[0];
    }
    part('when-month').textContent = format.month(here);
  }
  list.addEventListener('scroll', look, { passive: true });
  for (const type of ['wheel', 'pointerdown', 'keydown']) {
    list.addEventListener(type, () => (isThere = false), { passive: true });
  }

  const month = part('month');
  function goToDay(day: string) {
    const row = days.get(day)!;
    close();
    hear('leaf');
    here = day;
    isThere = true;
    look();
    goTo(row);
    // The keyboard goes on from there.
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    // Near the end of the plan it does not get to the top.
    if (!isReduced.matches) row.animate([{ backgroundColor: '#d9f0f2' }, {}], 1600);
  }
  when.addEventListener(
    'click',
    toggling(when, () => {
      look();
      const shown = shownDays().map(([day]) => day);
      drawMonth(month, { month: here, value: here, days: shown, format, pick: goToDay });
      open(month, when, true);
      month.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
    }),
  );
  part('to-today').addEventListener('click', () => goToDay(today));

  /* The time there is ---------------------------------------------------------------------------- */

  const over = part('over');
  const study = part<HTMLFormElement>('study');
  const place = part<HTMLInputElement>('place');
  /** What is picked there. The plan does not have it before they press the button for that. */
  const chosen = () => ({
    minutes: say.choices[place.valueAsNumber]!,
    weekdays: new FormData(study).getAll('weekdays').map(Number),
  });
  /** In words, what of it the plan does not have. */
  function changes() {
    const { minutes, weekdays } = chosen();
    const [days, before] = [weekdays, plan.weekdays].map(daysText);
    return together(
      minutes !== plan.minutes && fill(say.time, { time: format.duration(minutes) }),
      days !== before && fill(say.days, { days: days! }),
    );
  }
  /** Shows what is picked, and what would come of it, by the same rule that makes the change. */
  function offer() {
    const [words, next] = [changes(), chosen()];
    const { minutes, weekdays } = next;
    part('chosen').textContent = timeText(next);
    part('per-week').textContent = fill(say.perWeek, {
      duration: format.duration(minutes * weekdays.length),
    });
    place.ariaValueText = format.duration(minutes);
    place.parentElement!.style.setProperty(
      '--at',
      `${place.valueAsNumber / (say.choices.length - 1)}`,
    );

    const undone = (words ? schedule({ ...plan, ...next }) : plan).items.filter(
      ({ isDone }) => !isDone,
    );
    const lacking = undone.filter(({ date }) => !date);
    /** Those with work on them. */
    const busy = [...new Set(undone.flatMap(({ date }) => date ?? []))].toSorted();
    part('comes').textContent =
      lacking.length > 0
        ? fill(say.lacks, { names: names(lacking) })
        : together(
            say.fits[busy.length]!,
            busy.length > 1 && fill(say.last, { day: format.longDay(busy.at(-1)!) }),
          );
    const longest = Math.max(...busy.map((day) => minutesOn(undone, day)));
    part('longer').textContent =
      longest > minutes ? fill(say.longer, { duration: format.duration(longest) }) : '';
    part<HTMLButtonElement>('update').disabled = !words;
  }
  const show = (isShown: boolean) => {
    over.hidden = !isShown;
    // What lies under it cannot be used meanwhile.
    page.inert = isShown;
    if (!isShown) options.focus({ preventScroll: true });
  };
  const cancel = () => {
    hear('tap');
    show(false);
  };

  options.addEventListener(
    'click',
    toggling(options, () => {
      open(part('options-menu'), options, true);
      part('change-time').focus({ preventScroll: true });
    }),
  );
  part('change-time').addEventListener('click', () => {
    close();
    place.valueAsNumber = say.choices.indexOf(plan.minutes);
    for (const input of study.querySelectorAll<HTMLInputElement>('[name=weekdays]')) {
      input.checked = plan.weekdays.includes(Number(input.value));
    }
    offer();
    show(true);
    place.focus({ preventScroll: true });
  });
  // Also on the way, while the knob is dragged.
  study.addEventListener('input', ({ target }) => {
    // One day has to stay.
    if (chosen().weekdays.length === 0) (target as HTMLInputElement).checked = true;
    offer();
  });
  study.addEventListener('change', () => hear('tap'));
  study.addEventListener('submit', (e) => {
    e.preventDefault();
    const [words, next] = [changes(), chosen()];
    show(false);
    change(schedule({ ...plan, ...next }), words);
  });
  part('cancel').addEventListener('click', cancel);
  over.addEventListener('click', ({ target }) => target === over && cancel());
  over.addEventListener('keydown', ({ key }) => key === 'Escape' && cancel());

  /* The things to do ------------------------------------------------------------------------------ */

  function openDays(by: HTMLElement, id: string) {
    const { date } = itemOf(id);
    const choices = daysOf(plan).filter((day) => day !== date);
    menu.replaceChildren(
      ...choices.map((day) => {
        const [name, note] = [document.createElement('span'), document.createElement('small')];
        const minutes = minutesOn(plan.items, day);
        name.textContent = dayName(day);
        note.textContent = minutes > 0 ? format.duration(minutes) : '';
        const button = buttonOf([name, note], () => {
          close(true);
          const to = move(plan, id, day);
          const isFollowed = to.items.some(
            (item) => item.id !== id && item.date !== itemOf(item.id).date,
          );
          const words = fill(say.moved, { name: nameOf(id), day: format.longDay(day) });
          change(to, isFollowed ? `${words} ${say.later}` : words, 'sheet');
          goOn(id, '[data-does=another]');
        });
        button.role = 'menuitem';
        button.tabIndex = -1;
        return button;
      }),
    );
    open(menu, by);
    menu.scrollTop = 0;
    (menu.firstElementChild as HTMLElement).focus({ preventScroll: true });
  }

  list.addEventListener('click', ({ target }) => {
    const el = target as Element;
    const row = el.closest<HTMLElement>('.plan-item');
    if (!row) return;
    const id = row.dataset['item']!;
    const button = el.closest<HTMLElement>('[data-does]');
    if (el.closest('.plan-row')) {
      hear('note');
      picked = id;
      for (const each of rows.values()) each.toggleAttribute('data-picked', each === row);
      const { top } = row.getBoundingClientRect();
      draw();
      // It stays where the click was, though the one above it is a row again.
      list.scrollTop += row.getBoundingClientRect().top - top;
      const card = row.querySelector<HTMLElement>('.plan-card')!;
      card.focus({ preventScroll: true });
      const low = card.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom + 44;
      if (low > 0) list.scrollBy({ top: low, behavior: behavior() });
      return;
    }
    if (button?.dataset['does'] === 'another') {
      if (opened?.by === button) close(true);
      else openDays(button, id);
      return;
    }
    if (!button) return;
    const isDone = button.dataset['does'] === 'done';
    hear(isDone ? 'tick' : 'leaf');
    const item = itemOf(id);
    if (isDone) was.set(id, item.date);
    const date = isDone ? today : was.has(id) ? was.get(id)! : item.date;
    // Ticking it off does not open the next one in its place.
    picked = id;
    before = null;
    plan = {
      ...plan,
      items: plan.items.map((each) => (each.id === id ? { ...each, isDone, date } : each)),
    };
    tellNews(null);
    row.toggleAttribute('data-ticked', isDone);
    draw();
    goOn(id, isDone ? '.plan-undone' : '.plan-done');
  });
  part('undo').addEventListener('click', () => {
    if (!before) return;
    hear('leaf');
    ({ plan, picked } = before);
    before = null;
    tellNews(null);
    draw();
    options.focus({ preventScroll: true });
  });
  part('dismiss').addEventListener('click', () => {
    hear('tap');
    tellNews(null);
    options.focus({ preventScroll: true });
  });
  part('why').addEventListener('click', () => {
    hear('leaf');
    goTo(out);
  });

  draw(true);

  // Over the plan the wheel moves the website, until somebody has clicked in it.
  const box = part('made');
  const set = marks(room);
  set({ acts: true, sent: true });
  box.addEventListener('click', () => set({ used: true }));
  box.addEventListener('pointerdown', ({ pointerType }) => {
    if (pointerType !== 'touch') set({ engaged: true });
  });
  box.addEventListener('pointerleave', ({ pointerType }) => {
    if (pointerType !== 'touch') set({ engaged: false });
  });
}
