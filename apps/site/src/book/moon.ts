import { addDays, weekdayOf } from '../scripts/schedule.ts';
import type { PlanFormat } from '../scripts/plan-words.ts';
import type { SiteText } from '../text/index.ts';

/**
 * The chapter on the Moon of a real book, for what the plugins show: Charles A. Young, *Manual of
 * Astronomy*, 1902, chapter VII, pages 166 to 194. The page numbers were looked up in it.
 */
type Seven = SiteText['plugins']['seven'];

/** Its number in the book, and the page it begins on. */
export const CHAPTER = { number: 'VII', page: 166 };

/** The page that says what a word means. */
export const WORDS: [name: keyof Seven['words']['terms'], page: number][] = [
  ['conjunction', 167],
  ['month', 167],
  ['libration', 177],
  ['gibbous', 180],
  ['terminator', 180],
  ['shine', 181],
];

/** What is done on each day of the plan: pages of the chapter, or a quiz. */
export const DAYS: [step: keyof Seven['plan']['steps'], pages: string | null, minutes: number][] = [
  ['orbit', '166–173', 45],
  ['size', '173–176', 30],
  ['phases', '177–181', 45],
  ['quiz', null, 20],
  ['surface', '181–194', 45],
];
/** Of the days that are no weekend: when the exam is, and those with another book as well. */
const EXAM = 8;
const OTHER = [1, 3, 6, 10, 12];

/** On which days it is, from today on, without the weekends. */
export function daysFrom(today: string) {
  const open = Array.from({ length: 21 }, (_, i) => addDays(today, i)).filter(
    (day) => weekdayOf(day) % 6 !== 0,
  );
  return {
    days: open.slice(0, DAYS.length),
    others: OTHER.map((at) => open[at]!),
    exam: open[EXAM]!,
  };
}

/** As in the app (`AppIcon.astro`). */
const FLAG =
  '<svg class="app-icon" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14V2.5M3.5 3h8l-1.75 3 1.75 3h-8"/></svg>';
/** Four weeks from this one on, with what is on each day. The page is built with it, and brings it up to date. */
export function monthFrom(
  today: string,
  words: Seven['month'],
  app: SiteText['app']['plan'],
  format: PlanFormat,
): string {
  const { days, others, exam } = daysFrom(today);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  return Array.from({ length: 28 }, (_, i) => {
    const day = addDays(monday, i);
    const step = DAYS[days.indexOf(day)]?.[0];
    const on = [
      step && `<em>${step === 'quiz' ? app.quiz : words[step]}</em>`,
      others.includes(day) && `<em class="other">${words.other}</em>`,
      day === exam && `<b>${FLAG}<span>${app.exam}</span></b>`,
    ];
    const is =
      day === exam
        ? ' class="exam"'
        : day === today
          ? ' class="today"'
          : day < today
            ? ' class="past"'
            : '';
    return `<li${is}><span>${format.dayNumber(day)}</span>${on.filter(Boolean).join('')}</li>`;
  }).join('');
}

/** From one new moon to the next, in days. */
export const MONTH = 29.53;

/** How the Moon looks so many days after new moon, on a disk of 100 around 0, 0. */
export function moonOn(day: number) {
  const angle = (2 * Math.PI * day) / MONTH;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // Along the edge toward the Sun, and back along the line between dark and bright, half an ellipse.
  const isWaxing = sin >= 0;
  const isCrescent = cos > 0;
  const across = (Math.abs(cos) * 100).toFixed(2);
  return {
    lit: `M0-100A100 100 0 0 ${isWaxing ? 1 : 0} 0 100A${across} 100 0 0 ${isWaxing === isCrescent ? 0 : 1} 0-100z`,
    share: (1 - cos) / 2,
    /** One of eight, from new moon on. */
    phase: Math.round((day / MONTH) * 8) % 8,
    /** From above, in shares of the orbit: the Sun is to the left, and new moon on that side. */
    at: [-cos, sin] as const,
  };
}

/** Where the ideas stand on the map, which is 900 by 540, and what connects them. */
export const IDEAS: Record<keyof Seven['map']['ideas'], [x: number, y: number]> = {
  light: [120, 82],
  moon: [450, 82],
  earth: [770, 82],
  phases: [250, 276],
  libration: [596, 276],
  terminator: [140, 462],
  month: [410, 462],
  shine: [766, 462],
};
type Idea = keyof typeof IDEAS;
export const LINKS: [link: keyof Seven['map']['links'], from: Idea, to: Idea][] = [
  ['light', 'light', 'moon'],
  ['around', 'moon', 'earth'],
  ['phases', 'moon', 'phases'],
  ['face', 'moon', 'libration'],
  ['terminator', 'phases', 'terminator'],
  ['month', 'phases', 'month'],
  ['shine', 'earth', 'shine'],
];
