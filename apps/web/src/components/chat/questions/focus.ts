import type { KeyboardEvent } from 'react';

/**
 * Moves the focus between choices with the arrow keys. Picking one is always Enter, Space or a
 * click, since a pick can move on to the next question.
 */
export function moveFocus(e: KeyboardEvent<HTMLElement>, choices: string) {
  const forward = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1;
  const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: forward, ArrowLeft: -forward }[e.key];
  if (!step || !(e.target instanceof HTMLElement) || !e.target.matches(choices)) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(choices)];
  e.preventDefault();
  all[(all.indexOf(e.target) + step + all.length) % all.length]?.focus();
}
