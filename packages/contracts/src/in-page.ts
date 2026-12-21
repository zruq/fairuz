/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/**
 * What the window and the shell both do in the document of a part, so that the tutor's picture of
 * it has everything where the learner sees it. The shell sends these there as text: each can use
 * nothing from outside itself.
 */

/**
 * Makes tables and formulas that are wider than the column fit: a little smaller, or, when that is
 * not enough, with a scrollbar of their own. A frame has none, so the rest of them would be lost.
 * To be called whenever the width of the column or the size of its text has changed. Another way to fit
 * them moves the lines after them, and what people have drawn there.
 */
export function fitWide(document: Document): void {
  /** What can be wider than the column of a text, and can't be broken into lines. */
  const WIDE = 'table, math';
  /** Smaller than this share of its size, a formula is hard to read: better to scroll it. */
  const LEAST_FIT = 0.75;
  const root = document.documentElement;
  const mark = (element: HTMLElement, how: 'smaller' | 'scrolls', share = 1) => {
    element.setAttribute('data-fairuz-wide', how);
    element.style.setProperty('--fairuz-fit', share.toFixed(3));
  };
  for (const element of document.querySelectorAll<HTMLElement>('[data-fairuz-wide]')) {
    element.removeAttribute('data-fairuz-wide');
    element.style.removeProperty('--fairuz-fit');
  }
  root.removeAttribute('data-fairuz-overflows');
  if (root.scrollWidth <= root.clientWidth) return;

  const { left, right } = root.getBoundingClientRect();
  const wide = Array.from(document.body.querySelectorAll<HTMLElement>(WIDE)).filter((element) => {
    if (element.parentElement?.closest(WIDE)) return false;
    const box = element.getBoundingClientRect();
    if (box.width === 0) return false;
    return box.left < left || box.right > right || element.scrollWidth > element.clientWidth + 1;
  });
  // As something that scrolls, each one tells how much room it has, and how much it needs.
  for (const element of wide) mark(element, 'scrolls');
  const shares = wide.map((element) => element.clientWidth / Math.max(1, element.scrollWidth));
  wide.forEach((element, i) => {
    // Less than what fits exactly: sizes are rounded.
    const share = shares[i]! * 0.99;
    if (share >= LEAST_FIT) mark(element, 'smaller', share);
  });
  // What else a file made wider than the window.
  root.toggleAttribute('data-fairuz-overflows', root.scrollWidth > root.clientWidth);
}

/**
 * Where a picture is in its document, in CSS pixels: what can be seen of it, without the room it
 * leaves free in its box, which changes with the height of the window. Null for one without a size.
 * Drawings on a picture are saved as shares of this area: another one would move all of them.
 */
export function areaOfPicture(
  element: Element,
): { x: number; y: number; width: number; height: number } | null {
  const box = element.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  // Its box is in pixels of the document, and its style in those of the zoomed text.
  const zoom = element.currentCSSZoom ?? 1;
  const edge = (side: 'Left' | 'Right' | 'Top' | 'Bottom') =>
    (parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]) || 0) * zoom;
  const [x, y] = [box.x + edge('Left'), box.y + edge('Top')];
  const width = box.width - edge('Left') - edge('Right');
  const height = box.height - edge('Top') - edge('Bottom');
  if (width < 1 || height < 1) return null;

  let shape = 0;
  if (element.localName === 'svg') {
    const { viewBox, preserveAspectRatio } = element as SVGSVGElement;
    const fits =
      preserveAspectRatio.baseVal.meetOrSlice === 1 && preserveAspectRatio.baseVal.align > 1;
    const drawn = viewBox.baseVal;
    if (fits && drawn && drawn.height > 0) shape = drawn.width / drawn.height;
  } else if (style.objectFit === 'contain') {
    const { naturalWidth, naturalHeight } = element as HTMLImageElement;
    if (naturalHeight > 0) shape = naturalWidth / naturalHeight;
  }
  if (!(shape > 0)) return { x, y, width, height };
  const wide = Math.min(width, height * shape);
  const high = wide / shape;
  return { x: x + (width - wide) / 2, y: y + (height - high) / 2, width: wide, height: high };
}
