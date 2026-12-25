/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

import type { Look } from './last-look.ts';

/** However long the page takes, the window is not a picture for longer than this. */
const LONGEST_MS = 3000;
const FADE_MS = 120;
/** Set for the page that comes next. It goes with the window, and no other reload sets it. */
const SHOWS_LAST_LOOK = 'fairuz.showsLastLook';

/** Has the next page show the picture. Not a message, which could get lost with this page. */
export function passLook(): void {
  sessionStorage.setItem(SHOWS_LAST_LOOK, 'yes');
}

/** Covers this page if the last one passed its picture on. Returns what takes it off again. */
export function coverWith(take: () => Look | null): (() => void) | null {
  try {
    // First and in any case, so that it is not there for a later page: an error page has no storage.
    const look = take();
    const isPassedOn = sessionStorage.getItem(SHOWS_LAST_LOOK) !== null;
    sessionStorage.removeItem(SHOWS_LAST_LOOK);
    return look && isPassedOn ? cover(look) : null;
  } catch (err) {
    // The page can do without a picture, but not without the rest of the preload script.
    console.error('[fairuz] the picture of the last page could not be shown:', err);
    return null;
  }
}

/** Canvases want red first. */
export function redFirst(pixels: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const turned = new Uint8ClampedArray(pixels);
  const all = new Uint32Array(turned.buffer);
  for (let i = 0; i < all.length; i++) {
    const pixel = all[i]!;
    all[i] = (pixel & 0xff00ff00) | ((pixel & 0xff) << 16) | ((pixel >>> 16) & 0xff);
  }
  return turned;
}

/**
 * Puts a picture of the last page over this one, before it has drawn anything. A canvas, because an
 * image is decoded later, after a first frame without it. Returns what takes it off.
 */
function cover({ width, height, pixels }: Look): () => void {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.ariaHidden = 'true';
  Object.assign(canvas.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    // As large as it was, whatever the scale of the screen and the zoom are.
    width: `${width / devicePixelRatio}px`,
    height: `${height / devicePixelRatio}px`,
    maxWidth: 'none',
    zIndex: '2147483647',
  });
  canvas.getContext('2d')?.putImageData(new ImageData(redFirst(pixels), width, height), 0, 0);
  const show = () => document.documentElement.append(canvas);
  if (document.documentElement) show();
  else {
    new MutationObserver((_, observer) => {
      if (!document.documentElement) return;
      observer.disconnect();
      show();
    }).observe(document, { childList: true });
  }
  let isGoing = false;
  const remove = () => {
    if (isGoing) return;
    isGoing = true;
    clearTimeout(longest);
    canvas.style.pointerEvents = 'none';
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    void canvas
      .animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: isStill ? 0 : FADE_MS,
        fill: 'forwards',
      })
      .finished.finally(() => {
        canvas.remove();
        // The page can still call this, which would keep all the pixels.
        canvas.width = 0;
      });
  };
  const longest = setTimeout(remove, LONGEST_MS);
  return remove;
}
