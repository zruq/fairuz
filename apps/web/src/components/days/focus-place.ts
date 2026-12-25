/** Where a change can be seen, to give the keyboard back to it. */
export interface Place {
  /** What the work is from. Two of those can use the same ids. */
  sourceId: string | null;
  items: readonly string[];
  /** Where to look when the work is not listed, the likeliest day first. */
  days: readonly string[];
}

/** How long a menu or popup may take to close. */
const CLOSING_MS = 500;

const shown = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility());

function find({ sourceId, items, days }: Place) {
  for (const id of items) {
    // One with a space in it is only found where it stands alone, as in most places.
    const [item] = ['=', '~='].flatMap((is) =>
      shown(`[data-source="${CSS.escape(sourceId ?? '')}"][data-items${is}"${CSS.escape(id)}"]`),
    );
    if (item) return item;
  }
  for (const day of days) {
    // Small months to pick a day in come before the day itself.
    const el = shown(`[data-day="${day}"]`).at(-1);
    if (el) return el;
  }
  return undefined;
}

/**
 * A change can take away the button that made it, and the focus with it. Returns what gives the
 * focus to the changed work instead; nothing for a change made with the mouse.
 */
export function keepFocus(place: Place): () => void {
  if (!document.activeElement?.matches(':focus-visible')) return () => undefined;
  return () => {
    const until = performance.now() + CLOSING_MS;
    const look = () => {
      if (document.activeElement === document.body) find(place)?.focus();
      else if (performance.now() < until) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  };
}
