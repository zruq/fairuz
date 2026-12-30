/** What has to be the thing itself: a copy of a canvas is empty, and one of a frame loads again. */
const NOT_COPIED = 'canvas, iframe';

/**
 * A still copy of a page that is about to go. It goes into `over`, unseen until `show`: it has to be
 * in the document at once, as a frame can only be moved within that, or it loads again.
 */
export function stillOf(
  page: HTMLElement,
  over: HTMLElement,
): { show: () => void; remove: () => void } {
  const still = page.cloneNode(true) as HTMLElement;
  const [from, to] = [page, still].map((one) => [
    one,
    ...one.querySelectorAll<HTMLElement>('*'),
  ]) as [HTMLElement[], HTMLElement[]];
  const scrolled: Array<[HTMLElement, number, number]> = [];
  const own: Array<[Element, Element]> = [];
  const screen = window.innerHeight;
  from.forEach((one, i) => {
    const copy = to[i]!;
    if (one.scrollTop || one.scrollLeft) scrolled.push([copy, one.scrollTop, one.scrollLeft]);
    if (one.matches(NOT_COPIED)) own.push([one, copy]);
    else if (one instanceof HTMLInputElement || one instanceof HTMLTextAreaElement) {
      (copy as HTMLInputElement).value = one.value;
    } else if (one.matches('.chat-exchange')) {
      // Of a long chat only what is seen, or the copy would have to be laid out whole.
      const { top, bottom, height } = one.getBoundingClientRect();
      if (bottom < 0 || top > screen) {
        copy.style.height = `${height}px`;
        copy.style.contentVisibility = 'hidden';
      }
    }
  });
  still.inert = true;
  still.hidden = true;
  still.dataset.still = '';
  over.append(still);
  for (const [one, copy] of own) {
    const around = copy.parentNode!;
    if (around.moveBefore) around.moveBefore(one, copy);
    else around.insertBefore(one, copy);
    copy.remove();
  }
  return {
    show: () => {
      still.hidden = false;
      for (const [one, top, left] of scrolled) one.scrollTo({ top, left, behavior: 'instant' });
    },
    remove: () => still.remove(),
  };
}
