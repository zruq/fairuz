import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * A link between the words of a text: `role="link"`, with the look `fairuz-link`. It is no
 * button, whose words stay in one box and cannot go on in the next line, and no `<a>`, which has an
 * address to open by itself.
 */
const LINK = '[role="link"]';

/** The ends of the selection, to tell one from another. Null when nothing is selected. */
function selected(): unknown[] | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  return [anchorNode, anchorOffset, focusNode, focusOffset];
}
let selectedAtPress: unknown[] | null = null;

/**
 * Notes what is selected when the mouse goes down, for `clickedLink`: Chromium lets go of an older
 * selection only after the click. For the element around the links, or the link.
 */
export function pressStarts(): void {
  selectedAtPress = selected();
}

/** The link that was clicked, unless the press has only selected words of it. */
export function clickedLink(event: MouseEvent): HTMLElement | null {
  const link = (event.target as Element).closest<HTMLElement>(LINK);
  if (!link || event.detail === 0) return link;
  const now = selected();
  const isNew = now?.some((end, i) => end !== selectedAtPress?.[i]);
  return isNew && document.getSelection()?.containsNode(link, true) ? null : link;
}

/**
 * `pressStarts`, and lets the mouse select the words of a link. Chromium selects none in what can
 * have the focus, so while it looks where the focus goes, the link cannot.
 */
export function letSelect(event: MouseEvent): void {
  pressStarts();
  const link = (event.target as Element).closest<HTMLElement>(LINK);
  if (!link) return;
  link.removeAttribute('tabindex');
  setTimeout(() => {
    link.tabIndex = 0;
  });
}

/** Enter on a link is a click. For the element around the links. */
export function pressLink(event: KeyboardEvent): void {
  const { target } = event;
  if (event.key !== 'Enter' || event.defaultPrevented) return;
  if (!(target instanceof HTMLElement) || !target.matches(LINK)) return;
  event.preventDefault();
  target.click();
}

/** Whether something happens on a link in an editor, where it is the link's and not the editor's. */
export const isOnLink = ({ target, type }: Event): boolean =>
  target instanceof Element &&
  target.closest(LINK) !== null &&
  !type.startsWith('drag') &&
  type !== 'drop';
