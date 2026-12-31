import { addDays, weekdayOf, type Work } from '../scripts/schedule.ts';

/**
 * A study plan for the arm, from Gray's Anatomy. What each thing is called and why it is there
 * stands in the text of the site, under the same names.
 */

export const MINUTES = 45;
/** What it can be changed to. */
export const CHOICES = [
  15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480, 540, 600,
];
/** The days up to the exam that a plan can have, with that of the exam. */
export const DAYS = 21;

/**
 * When the plan of a day has its exam, and the weekdays it uses, 0 Sunday to 6 Saturday. One of them
 * stays free: Sunday, and Saturday for somebody who looks on a Sunday and would have nothing today.
 */
export function termsOn(today: string) {
  const exam = addDays(today, 18);
  // Nobody has an exam at a weekend, which begins on Friday in some of the countries that read Arabic.
  const later = { 5: -1, 6: 2, 0: 1 }[weekdayOf(exam)] ?? 0;
  const weekdays = weekdayOf(today) === 0 ? [0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6];
  return { today, exam: addDays(exam, later), minutes: MINUTES, weekdays };
}

/** What it is done with: pages of the book, or what is drawn on its sheet. */
export type Face = [from: number, to: number] | 'talk' | 'quiz' | 'plexus' | 'shoulder';

interface Item extends Work {
  face: Face;
  /** The page on top, if not the first. */
  front?: number;
}

const read = <Id extends string>(
  id: Id,
  topic: string,
  minutes: number,
  from: number,
  to: number,
): Item & { id: Id; face: [number, number] } => ({
  id,
  topic,
  kind: 'read',
  minutes,
  face: [from, to],
});

export const ITEMS = [
  read('hand', 'hand', 30, 222, 227),
  { id: 'wrist', topic: 'hand', kind: 'practice', minutes: 15, face: 'talk' },
  read('elbow', 'elbow', 25, 321, 324),
  { id: 'handElbow', topic: 'elbow', kind: 'quiz', minutes: 20, face: 'quiz' },
  read('plexus', 'plexus', 45, 930, 937),
  { id: 'drawPlexus', topic: 'plexus', kind: 'practice', minutes: 20, face: 'plexus' },
  read('forearm', 'forearm', 25, 214, 220),
  read('shoulder', 'shoulder', 30, 201, 213),
  { id: 'drawShoulder', topic: 'shoulder', kind: 'practice', minutes: 15, face: 'shoulder' },
  read('shoulderMuscles', 'muscles', 25, 438, 442),
  read('shoulderJoint', 'joint', 20, 318, 321),
  read('upperArm', 'muscles', 25, 443, 445),
  { id: 'soFar', topic: 'muscles', kind: 'quiz', minutes: 20, face: 'quiz' },
  read('front', 'forearmMuscles', 30, 447, 450),
  { id: 'wristAgain', topic: 'hand', kind: 'practice', minutes: 15, again: true, face: 'talk' },
  read('back', 'forearmMuscles', 30, 451, 456),
  {
    id: 'plexusAgain',
    topic: 'plexus',
    kind: 'practice',
    minutes: 15,
    again: true,
    face: 'plexus',
  },
  { ...read('nerves', 'nerves', 45, 938, 944), front: 940 },
  read('arteries', 'arteries', 45, 587, 598),
  { ...read('handMuscles', 'handMuscles', 30, 462, 465), priority: 'useful' },
  { ...read('tendons', 'tendons', 15, 457, 459), priority: 'useful' },
  { ...read('veins', 'veins', 25, 661, 664), priority: 'extra' },
  { ...read('lymph', 'lymph', 15, 699, 700), priority: 'extra' },
  { id: 'exam', topic: null, kind: 'quiz', minutes: 45, atEnd: true, face: 'quiz' },
  { id: 'mixUps', topic: null, kind: 'practice', minutes: 30, atEnd: true, face: 'talk' },
] as const satisfies readonly Item[];

export type ItemId = (typeof ITEMS)[number]['id'];

/** Everything, on no day yet. */
export const ALL = ITEMS.map((item) => ({ ...item, date: null, isPinned: false, isDone: false }));
