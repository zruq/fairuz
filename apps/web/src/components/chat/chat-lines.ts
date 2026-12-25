/** A line of a chat, and how far below the top of the page it stood. */
export interface Place {
  /** The reply or message it is in. Null for what is over the first one. */
  within: string | null;
  /** One of `KINDS`, counted by itself: a finished reply can show its steps in fewer lines. */
  kind: string;
  line: number;
  offset: number;
}

/** What a place in a chat can be: a message, a line of text, something the tutor did or made. */
const KINDS = [
  '[data-said]',
  '.fairuz-prose :is(p, li, pre), .fairuz-math-display, .fairuz-link',
  '.tutor-reply > ul > li, .reply-row',
];
export const CHAT_LINES = KINDS.join(', ');

/** How far an element is below the top of what scrolls it. */
export const topIn = (scroller: Element, element: Element | Range) =>
  element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/** A reply goes by its turn, which it has from its first word on; it is a message once it is saved. */
function nameOf(line: Element): string | null {
  const holder = line.closest<HTMLElement>('[data-turn], [data-message-id]');
  if (!holder) return null;
  const { turn, messageId } = holder.dataset;
  return turn
    ? `[data-turn="${CSS.escape(turn)}"]`
    : `[data-message-id="${CSS.escape(messageId ?? '')}"]`;
}

export function placeOf(scroller: Element, line: Element, offset: number): Place {
  const within = nameOf(line);
  const holder = within === null ? scroller : scroller.querySelector(within);
  const kind = KINDS.find((each) => line.matches(each)) ?? CHAT_LINES;
  return { within, kind, line: [...(holder?.querySelectorAll(kind) ?? [])].indexOf(line), offset };
}

/** Where a place is now: its line, the last one when there are fewer, or else its message. */
export function lineAt(scroller: Element, { within, kind, line }: Place): Element | null {
  const holder = within === null ? scroller : scroller.querySelector(within);
  if (!holder) return null;
  const lines = holder.querySelectorAll(kind);
  return lines[line] ?? lines[lines.length - 1] ?? (within === null ? null : holder);
}

/** The first line that begins on the page, or the one that fills it. */
export function firstOnPage(scroller: Element): Element | null {
  let above: Element | null = null;
  for (const line of scroller.querySelectorAll(CHAT_LINES)) {
    const top = topIn(scroller, line);
    if (top >= 0) return above && top > scroller.clientHeight ? above : line;
    above = line;
  }
  return above;
}
