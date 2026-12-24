import type { TextStart } from '@fairuz/contracts';

/**
 * How far down its page a PDF was in each entry of the window's history. The URL only names the
 * page: with this, Back returns to the very line a link or a citation was followed from, and
 * loading the window again loses nothing.
 */

/** A place in a text, and how far below the top of the view it was. */
interface HeldPlace extends TextStart {
  offset: number;
}
/** For a page, a share of its height, below 0 when a little above it. */
type Spot = number | HeldPlace;

const STORAGE_KEY = 'fairuz.reader-spots';
/** Far more than anyone goes back through. */
const MOST_KEPT = 300;

const hasWindow = typeof window !== 'undefined';

/** The entry of the window's history that is showing. */
function entry(): string | null {
  return window.navigation.currentEntry?.key ?? null;
}

function stored(): [string, Spot][] {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(saved)
      ? saved.filter(
          (item): item is [string, Spot] =>
            Array.isArray(item) &&
            typeof item[0] === 'string' &&
            (typeof item[1] === 'number' || typeof item[1]?.part === 'number'),
        )
      : [];
  } catch {
    return [];
  }
}

const spots = new Map(hasWindow ? stored() : []);
/** The entry the window went back or forward to, or was loaded at. New entries start afresh. */
let returnedTo = hasWindow ? entry() : null;
/** PDFs that are back where they were since then. */
const settled = new Set<string>();

if (hasWindow) {
  // Unlike `popstate`, this comes before the router draws the entry, which asks for its spot.
  window.navigation.addEventListener('currententrychange', (e) => {
    if (e.navigationType !== 'traverse') return;
    returnedTo = entry();
    settled.clear();
  });
  window.addEventListener('pagehide', () => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...spots]));
    } catch {
      // Full, or not allowed: pages then open at their top.
    }
  });
}

function keep(resourceId: string, page: number, spot: Spot): void {
  const at = entry();
  if (at === null) return;
  const key = `${at}:${resourceId}:${page}`;
  // The latest goes last, so that the oldest are dropped.
  spots.delete(key);
  spots.set(key, spot);
  const [oldest] = spots.keys();
  if (spots.size > MOST_KEPT && oldest !== undefined) spots.delete(oldest);
}

function take(resourceId: string, page: number): Spot | null {
  const at = entry();
  if (at === null || at !== returnedTo || settled.has(resourceId)) return null;
  settled.add(resourceId);
  return spots.get(`${at}:${resourceId}:${page}`) ?? null;
}

export const keepSpot = (resourceId: string, page: number, spot: number): void =>
  keep(resourceId, page, spot);

/** Where the page was in this entry, once, when the learner has just come back to it. */
export function takeSpot(resourceId: string, page: number): number | null {
  const spot = take(resourceId, page);
  return typeof spot === 'number' ? spot : null;
}

/** The same for a text. */
export const keepPlace = (resourceId: string, page: number, place: HeldPlace): void =>
  keep(`${resourceId}#text`, page, place);

export function takePlace(resourceId: string, page: number): HeldPlace | null {
  const spot = take(`${resourceId}#text`, page);
  return typeof spot === 'object' ? spot : null;
}
