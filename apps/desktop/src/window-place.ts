import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from 'electron';
import { z } from 'zod';
import { TITLE_BAR_HEIGHT } from './interface-size.ts';

const USUAL_SIZE = { width: 1440, height: 920 };
const LEAST_SIZE = { width: 1024, height: 680 };
/**
 * So much smaller than a screen it can always be made. Otherwise a maximized one can be higher than
 * the screen: on Linux Electron adds the shadow to the least size, and on Wayland no app is told of
 * the bars on a screen.
 */
const LEAST_SPARE = 100;
/** So much of the header has to be on a screen that the window can be moved by it. */
const GRIP_WIDTH = 200;
/** Windows counts the edges that a window is resized by as part of it, and nobody sees them. */
const UNSEEN_EDGES = 16;
/** With a scale such as 125 %, a window that is only moved seems to change its size by that much. */
const ROUNDING = 2;
/** On its way to being maximized, a window has sizes of its own, one right after the other. */
const STILL_AFTER_MS = 200;
/** Long enough for the way into full screen to be over. */
const SAVE_AFTER_MS = 1_000;

const RectangleSchema = z.object({
  x: z.int(),
  y: z.int(),
  width: z.int(),
  height: z.int(),
});
const WindowPlaceSchema = z.object({
  /** What it has when it is not maximized. */
  width: z.int().positive(),
  height: z.int().positive(),
  /** Missing where only the system knows it. */
  at: z
    .object({
      x: z.int(),
      y: z.int(),
      /** What windows could use of the screens it was on. */
      screens: z.array(RectangleSchema),
    })
    .optional(),
  isMaximized: z.boolean(),
});
type WindowPlace = z.infer<typeof WindowPlaceSchema>;
type Size = Pick<Rectangle, 'width' | 'height'>;

/** The part of a window that a screen shows. */
function shown(window: Rectangle, screen: Rectangle): Rectangle {
  const x = Math.max(window.x, screen.x);
  const y = Math.max(window.y, screen.y);
  const right = Math.min(window.x + window.width, screen.x + screen.width);
  const bottom = Math.min(window.y + window.height, screen.y + screen.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

function shownArea(window: Rectangle, screen: Rectangle): number {
  const { width, height } = shown(window, screen);
  return width * height;
}

/** First the screen that shows most of it. */
const byShare = (window: Rectangle, screens: readonly Rectangle[]) =>
  screens.toSorted((a, b) => shownArea(window, b) - shownArea(window, a));

const isSame = (a: Rectangle, b: Rectangle) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

function hasGrip(window: Rectangle, screen: Rectangle): boolean {
  const { width, height } = shown({ ...window, height: TITLE_BAR_HEIGHT }, screen);
  return width >= GRIP_WIDTH && height >= TITLE_BAR_HEIGHT - UNSEEN_EDGES;
}

function isWhole(window: Rectangle, screen: Rectangle): boolean {
  const { width, height } = shown(window, screen);
  return width >= window.width - UNSEEN_EDGES && height >= window.height - UNSEEN_EDGES;
}

/** Partly off the screen only where the learner left it like that, on `was`. */
function canStay(window: Rectangle, was: Rectangle[], screens: Rectangle[]): boolean {
  if (screens.some((screen) => isWhole(window, screen))) return true;
  const isAsItWas = was.every((one) => screens.some((screen) => isSame(one, screen)));
  return isAsItWas && was.some((screen) => hasGrip(window, screen));
}

/** While a screen is being changed, there can be one without a size. */
const usable = (screens: readonly Rectangle[]) =>
  screens.filter((screen) => screen.width > 0 && screen.height > 0);

/** What Fairuz is made for, or less where a screen is small. */
function leastSize(screens: readonly Rectangle[]): Size {
  const all = usable(screens);
  return {
    width: Math.min(LEAST_SIZE.width, ...all.map(({ width }) => width - LEAST_SPARE)),
    height: Math.min(LEAST_SIZE.height, ...all.map(({ height }) => height - LEAST_SPARE)),
  };
}

/**
 * Where a window opens: where it was, or in the middle of a screen when it is not in reach there.
 * `screens` are the parts of the screens that windows can use, that of the main one first.
 */
export function boundsFor(left: WindowPlace | null, screens: readonly Rectangle[]): Rectangle {
  const wanted = left ?? USUAL_SIZE;
  const least = leastSize(screens);
  const width = Math.max(wanted.width, least.width);
  const height = Math.max(wanted.height, least.height);
  let near = usable(screens);
  if (left?.at) {
    const last = { x: left.at.x, y: left.at.y, width, height };
    if (canStay(last, left.at.screens, near)) return last;
    near = byShare(last, near);
  }

  // The screen it was on, or else the main one, unless only another has room for what was left.
  const hasRoom = (one: Rectangle) => width <= one.width && height <= one.height;
  const screen = (left && near.find(hasRoom)) || near[0];
  if (!screen) return { x: 0, y: 0, width, height };
  const fitting = {
    width: Math.min(width, screen.width),
    height: Math.min(height, screen.height),
  };
  return {
    x: Math.round(screen.x + (screen.width - fitting.width) / 2),
    y: Math.round(screen.y + (screen.height - fitting.height) / 2),
    ...fitting,
  };
}

function read(path: string): WindowPlace | null {
  try {
    return WindowPlaceSchema.safeParse(JSON.parse(readFileSync(path, 'utf8'))).data ?? null;
  } catch {
    return null;
  }
}

function write(path: string, place: WindowPlace): void {
  writeFileSync(`${path}.new`, JSON.stringify(place), { mode: 0o600 });
  renameSync(`${path}.new`, path);
}

export interface WindowPlaceOptions {
  path: string;
  /** What windows can use of each screen now, the main one first. */
  screens: () => readonly Rectangle[];
  platform: NodeJS.Platform;
  /** There an app does not learn where its window is, and is told a place that is made up. */
  isWayland: boolean;
}

/** Opens a window as the last one was left. */
export function windowPlace({ path, screens, platform, isWayland }: WindowPlaceOptions): {
  /** What the window is made with. */
  options: BrowserWindowConstructorOptions;
  /** For that window, right after. From here on it is kept how the learner leaves it. */
  follow: (window: BrowserWindow) => void;
} {
  const found = read(path);
  const left = found && isWayland ? { ...found, at: undefined } : found;
  const bounds = boundsFor(left, screens());
  const least = leastSize(screens());
  const placeAt = ({ x, y, width, height }: Rectangle): WindowPlace => {
    const on = screens().filter((screen) => shownArea({ x, y, width, height }, screen) > 0);
    return {
      width,
      height,
      at: isWayland ? undefined : { x, y, screens: on },
      isMaximized: false,
    };
  };

  /** For one that is maximized now. That can be on another screen, where it then opens. */
  const maximized = (place: WindowPlace, now: Rectangle): WindowPlace => {
    const { width, height, at } = place;
    const all = screens();
    const [screen] = byShare(now, all);
    const isThere = !at || !screen || byShare({ ...at, width, height }, all)[0] === screen;
    const last = isThere ? place : placeAt(boundsFor({ ...place, at: undefined }, [screen]));
    return { ...last, isMaximized: true };
  };

  const follow = (window: BrowserWindow) => {
    // On a second screen with another scale it first gets a wrong size (electron/electron#10862).
    if (platform !== 'linux') window.setBounds(bounds);
    // At 125 % or 175 %, X11 gives it a few pixels more than it was asked for. Were they saved, it
    // would grow with every start. So a side that nobody has changed since is saved as it was asked.
    const opened = window.getBounds();
    const asLeft = (now: Rectangle): Rectangle => {
      const side = (name: keyof Rectangle) =>
        Math.abs(now[name] - opened[name]) <= ROUNDING ? bounds[name] : now[name];
      return { x: side('x'), y: side('y'), width: side('width'), height: side('height') };
    };
    if (left?.isMaximized) {
      window.maximize();
      // On a Mac, that alone leaves it behind the others.
      window.show();
    }

    // `getNormalBounds` can be wrong while it is maximized: with X11 once it was minimized or full
    // screen, and on a Mac when the system maximized it (Electron 45). So what it had before counts.
    let place: WindowPlace = { ...placeAt(bounds), isMaximized: left?.isMaximized ?? false };
    const note = () => {
      // It does not come back like this. What it was before counts.
      if (window.isMinimized() || window.isFullScreen()) return;
      const now = window.getBounds();
      place = window.isMaximized() ? maximized(place, now) : placeAt(asLeft(now));
    };
    const save = () => {
      try {
        write(path, place);
      } catch {
        // Then it opens as it did this time.
      }
    };

    let noting: NodeJS.Timeout | undefined;
    let saving: NodeJS.Timeout | undefined;
    const changed = () => {
      clearTimeout(noting);
      clearTimeout(saving);
      noting = setTimeout(note, STILL_AFTER_MS);
      saving = setTimeout(() => {
        saving = undefined;
        if (!window.isFullScreen()) save();
      }, SAVE_AFTER_MS);
    };
    window.on('resize', changed);
    window.on('move', changed);
    window.on('maximize', changed);
    window.on('unmaximize', changed);
    window.on('restore', changed);
    window.on('leave-full-screen', changed);
    window.on('closed', () => {
      clearTimeout(noting);
      clearTimeout(saving);
      if (saving) save();
    });
  };

  return {
    options: {
      ...bounds,
      minWidth: least.width,
      minHeight: least.height,
      // Not first in its other size.
      show: !left?.isMaximized,
    },
    follow,
  };
}
