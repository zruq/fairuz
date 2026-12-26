/**
 * Bruegel's tower on the page to take part, in units of which the painting is 1500 wide. The pictures
 * are in `Tower.astro`, because `scripts/tower.ts` reads this too.
 */
export const PAINTED = { width: 1500, height: 1097.6 };
/** What of it is seen: its middle, and how wide that is. */
export type View = readonly [x: number, y: number, width: number];
/** Left, top, width and height of a part of it. */
export type Box = readonly [x: number, y: number, width: number, height: number];

/** For so long each place stays while somebody scrolls, and so long it takes to the next, in screens. */
export const STAYS = 0.5;
export const GOES = 0.85;
/** The whole tower stays for less: one sees that there is more. */
export const BEGINS = 0.18;

interface Place {
  wall: string;
  ink: string;
  view: View;
  /** Where the sharp picture of it lies, `pictures/babel-*.jpg`. As in `cut-pictures.ts`. */
  box: Box;
  /** What the issue for each idea is called when somebody opens one, in English in every language. */
  ideas: string[];
}

/** Beside the whole tower. */
export const FRONT = { wall: '#cbbfe3', ink: '#2a1a3a' };

/** Where people work on something that Fairuz needs too, from the ground to the top. */
export const PLACES = {
  /** The masons with their stones. */
  aid: {
    wall: '#2c4a37',
    ink: '#f6e9b4',
    view: [500, 960, 460],
    box: [60, 640, 780, 457],
    ideas: ['Study aid: who did it?', 'Study aid: an oral exam'],
  },
  /** The wheel that lifts what is heavy. */
  try: {
    wall: '#f1ca4e',
    ink: '#2b1b12',
    view: [1118, 730, 400],
    box: [840, 500, 560, 450],
    ideas: [],
  },
  /** Houses that people have built onto the tower for themselves. */
  plugin: {
    wall: '#22315f',
    ink: '#f6ead2',
    view: [522, 485, 330],
    box: [240, 250, 560, 450],
    ideas: ['Plugin: a board for chess books', 'Plugin: read it aloud'],
  },
  /** The red inside of it. */
  app: {
    wall: '#f0cfd0',
    ink: '#2a1a2c',
    view: [800, 330, 440],
    box: [500, 90, 600, 480],
    ideas: ['Greek and Russian in scans'],
  },
  /** The top, which nobody finished because they no longer understood each other. */
  translate: {
    wall: '#bce2e6',
    ink: '#0b3844',
    view: [775, 130, 350],
    box: [460, 0, 640, 480],
    ideas: [],
  },
} satisfies Record<string, Place>;
export type PlaceName = keyof typeof PLACES;
