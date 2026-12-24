/** What a bar of buttons looks like once it is `data-tight`: icons, and more lines if it has to. */
export const TIGHT =
  'data-tight:flex-wrap data-tight:[&_[data-icon]>span]:sr-only data-tight:[&_[data-icon]]:px-2';

/** Leaves the words out where a bar is wider than there is room, to keep it on one line. */
export function fitBar(bar: HTMLElement, room: number): void {
  bar.style.maxWidth = `${room}px`;
  delete bar.dataset.tight;
  if (bar.scrollWidth > bar.clientWidth) bar.dataset.tight = '';
}
