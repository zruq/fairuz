/**
 * What opens in the first talks of the page to get started (`FirstTalk.astro`), the same in every
 * language: which of the things that people gave Fairuz each is about, and for each answer where its two
 * starts lead. What is said there is in `src/text/`.
 */
export type TalkId = 'gray' | 'quixote' | 'notes';
export type Scan = 'hand' | 'shoulder' | 'sheet';
export type Chapter = 'one' | 'eight';

interface Opens {
  thing: 'pdf' | 'epub' | 'photos';
  scans: Scan[];
  chapters: Chapter[];
  at: [first: Scan | Chapter, second: Scan | Chapter][];
}
export const OPENS: Record<TalkId, Opens> = {
  gray: {
    thing: 'pdf',
    scans: ['hand', 'shoulder'],
    chapters: [],
    at: [
      ['hand', 'hand'],
      ['shoulder', 'hand'],
      ['hand', 'hand'],
    ],
  },
  quixote: {
    thing: 'epub',
    scans: [],
    chapters: ['one', 'eight'],
    at: [
      ['one', 'one'],
      ['one', 'one'],
      ['one', 'eight'],
    ],
  },
  notes: {
    thing: 'photos',
    scans: ['sheet'],
    chapters: [],
    at: [
      ['sheet', 'sheet'],
      ['sheet', 'sheet'],
      ['sheet', 'sheet'],
    ],
  },
};

/** The page that is open. */
export const PAGES: Record<Scan, number> = { hand: 222, shoulder: 438, sheet: 1 };

/** Don Quixote as John Ormsby translated it. Compared with the text at Wikisource. */
export const CHAPTERS: Record<Chapter, { title: string; about: string; words: string[] }> = {
  one: {
    title: 'Chapter I',
    about:
      'Which treats of the character and pursuits of the famous gentleman Don Quixote of La Mancha',
    words: [
      'In a village of La Mancha, the name of which I have no desire to call to mind, there lived not long since one of those gentlemen that keep a lance in the lance-rack, an old buckler, a lean hack, and a greyhound for coursing. An olla of rather more beef than mutton, a salad on most nights, scraps on Saturdays, lentils on Fridays, and a pigeon or so extra on Sundays, made away with three-quarters of his income.',
    ],
  },
  eight: {
    title: 'Chapter VIII',
    about:
      'Of the good fortune which the valiant Don Quixote had in the terrible and undreamt-of adventure of the windmills',
    words: [
      'At this point they came in sight of thirty or forty windmills that there are on that plain, and as soon as Don Quixote saw them he said to his squire, “Fortune is arranging matters for us better than we could have shaped our desires ourselves, for look there, friend Sancho Panza, where thirty or more monstrous giants present themselves, all of whom I mean to engage in battle and slay, and with whose spoils we shall begin to make our fortunes; for this is righteous warfare, and it is God’s good service to sweep so evil a breed from off the face of the earth.”',
    ],
  },
};
