import type { PlanFormat } from './plan-words.ts';
import { addDays, weekdayOf } from './schedule.ts';
import { buttonOf, isRtl } from './scene.ts';

/** Every month takes six weeks, so that nothing moves from one to the next. */
const CELLS = 42;

interface Month {
  /** Any day of the month that is shown. */
  month: string;
  /** The day they are at. */
  value: string;
  /** Those that can be picked, in order. */
  days: readonly string[];
  format: PlanFormat;
  pick: (day: string) => void;
}

/** Draws a month to pick a day from into `box`, which has a place for each part of it. */
export function drawMonth(box: HTMLElement, { month, ...rest }: Month): void {
  const { value, days, format, pick } = rest;
  const part = (name: string) => box.querySelector<HTMLButtonElement>(`[data-month=${name}]`)!;
  const isIn = (day: string) => day.slice(0, 7) === month.slice(0, 7);
  const first = `${month.slice(0, 7)}-01`;
  const start = addDays(first, -((weekdayOf(first) + 6) % 7));
  part('name').textContent = format.month(first);

  const cells = Array.from({ length: CELLS }, (_, i) => {
    const day = addDays(start, i);
    const cell = buttonOf([format.dayNumber(day)], () => pick(day));
    cell.ariaLabel = format.longDay(day);
    cell.disabled = !days.includes(day);
    cell.toggleAttribute('data-beside', !isIn(day));
    if (day === value) cell.ariaCurrent = 'date';
    return cell;
  });
  part('days').replaceChildren(...cells);
  part('days').onkeydown = (e) => {
    const forward = isRtl() ? -1 : 1;
    const step = { ArrowRight: forward, ArrowLeft: -forward, ArrowDown: 7, ArrowUp: -7 }[e.key];
    if (!step) return;
    e.preventDefault();
    let at = cells.indexOf(e.target as HTMLButtonElement);
    do at += step;
    while (cells[at]?.disabled);
    cells[at]?.focus();
  };

  const turn = (name: string, day: string, isThere: boolean) => {
    const button = part(name);
    button.disabled = !isThere;
    button.onclick = () => {
      drawMonth(box, { month: day, ...rest });
      // The keyboard stays in it when there is nothing further this way.
      if (button.disabled) box.querySelector<HTMLElement>('button:enabled')!.focus();
    };
  };
  turn('before', addDays(first, -1), days[0]! < first);
  turn('after', addDays(first, 31), days.at(-1)! >= addDays(first, 31).slice(0, 7));
}
