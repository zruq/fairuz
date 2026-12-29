import { daysFrom, monthFrom, moonOn } from '../book/moon.ts';
import { fill, formatOf } from './plan-words.ts';
import { partsOf } from './scene.ts';
import { addDays } from './schedule.ts';
import { glossary, knowFirst, plan } from './seven-items.ts';

/** What is on has a tab in the window, and what is shown there is at the front. */
export function seven(room: HTMLElement): void {
  const all = (name: string) => [...room.querySelectorAll<HTMLElement>(`[data-${name}]`)];
  const [views, tabs, rows] = [all('view'), all('tab'), all('plugin')];
  const switchOf = (row: HTMLElement) => row.querySelector<HTMLElement>('[role=switch]')!;
  const isOn = (id: string) => {
    const row = rows.find(({ dataset }) => dataset['plugin'] === id);
    // The book has none.
    return !row || switchOf(row).ariaChecked === 'true';
  };
  let front = 'interactive';
  const draw = () => {
    for (const view of views) view.hidden = view.dataset['view'] !== front;
    for (const tab of tabs) {
      tab.hidden = !isOn(tab.dataset['tab']!);
      tab.toggleAttribute('data-front', tab.dataset['tab'] === front);
    }
    for (const row of rows) row.toggleAttribute('data-front', row.dataset['plugin'] === front);
  };
  const turn = (row: HTMLElement, on: boolean) => {
    const id = row.dataset['plugin']!;
    switchOf(row).ariaChecked = String(on);
    if (on) front = id;
    else if (front === id) {
      // The one beside it comes to the front, as with a tab that is closed.
      const order = tabs.map(({ dataset }) => dataset['tab']!);
      const at = order.indexOf(id);
      front = [
        ...order.slice(at + 1),
        ...order.slice(0, at < 0 ? undefined : at).toReversed(),
      ].find(isOn)!;
    }
    draw();
  };
  /** On a phone the window is under the list, and what comes to the front there would be out of sight. */
  const see = () => {
    const [list, stage] = [rows[0]!.parentElement!, room.querySelector('.seven-window')!];
    if (stage.getBoundingClientRect().top < list.getBoundingClientRect().bottom) return;
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    stage.scrollIntoView({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
  };
  // From then on, what comes to the front moves a little.
  room.addEventListener('click', () => room.toggleAttribute('data-used', true), { once: true });
  for (const row of rows) {
    switchOf(row).onclick = () => turn(row, switchOf(row).ariaChecked !== 'true');
    row.querySelector<HTMLElement>('[data-show]')!.onclick = () => {
      turn(row, true);
      see();
    };
  }
  for (const tab of tabs) {
    tab.onclick = () => {
      front = tab.dataset['tab']!;
      draw();
    };
  }
  draw();
  turnMoon(room);
  bringUpToDate(room);
  const viewOf = (id: string) => views.find(({ dataset }) => dataset['view'] === id)!;
  glossary(viewOf('glossary'));
  knowFirst(viewOf('know-first'));
  plan(viewOf('study-plan'));
  partsOf(room)('to-plan').onclick = () =>
    turn(
      rows.find(({ dataset }) => dataset['plugin'] === 'study-plan')!,
      true,
    );
}

/** The slider moves the Moon, as it is seen and from above. */
function turnMoon(room: HTMLElement): void {
  const part = partsOf(room);
  const slider = part<HTMLInputElement>('slider');
  const names = JSON.parse(part('phase').dataset['names']!) as string[];
  const percent = new Intl.NumberFormat(document.documentElement.lang, { style: 'percent' });
  slider.oninput = () => {
    const day = Number(slider.value);
    const { at, lit, phase, share } = moonOn(day);
    part('lit').setAttribute('d', lit);
    part('there').setAttribute('transform', `translate(${at[0] * 84} ${at[1] * 84})`);
    part('phase').textContent = names[phase]!;
    part('share').textContent = fill(part('share').dataset['says']!, {
      share: percent.format(share),
    });
    part('day').textContent = fill(part('day').dataset['says']!, { day: String(Math.floor(day)) });
    slider.style.setProperty('--at', `${(day / 29.5) * 100}%`);
  };
}

/** The page was built on another day than this. */
function bringUpToDate(room: HTMLElement): void {
  const part = partsOf(room);
  const calendar = room.querySelector<HTMLElement>('[data-words]')!;
  const { month, plan: title, app } = JSON.parse(calendar.dataset['words']!);
  const format = formatOf(document.documentElement.lang);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((each) => String(each).padStart(2, '0'))
    .join('-');
  const { days, exam } = daysFrom(today);
  part('month').textContent = format.month(today);
  part('weeks').innerHTML = monthFrom(today, month, app, format);
  for (const el of room.querySelectorAll<HTMLElement>('[data-day]')) {
    const day = el.dataset['day'] === 'exam' ? exam : days[Number(el.dataset['day'])]!;
    const isNext = day === addDays(today, 1);
    el.textContent = day === today ? app.today : isNext ? app.tomorrow : format.day(day);
  }
  part('exam-on').textContent = fill(app.examOn, { day: format.day(exam) });
  room.querySelector('[data-view="study-plan"] .item-title')!.textContent = fill(title, {
    day: format.monthDay(exam),
  });
}
