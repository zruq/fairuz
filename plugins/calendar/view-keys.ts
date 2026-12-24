import { useEffect, useRef } from 'react';
import type { CalendarView, CalendarViewState } from './calendar-view';

const VIEW_KEYS = { week: 'w', month: 'm', agenda: 'a' } satisfies Record<CalendarView, string>;
export const TODAY_KEY = 't';
export const keyOf = (view: CalendarView) => VIEW_KEYS[view];

/** The letter of a key, by its place on keyboards of another script, such as Arabic. */
const letterOf = ({ key, code }: KeyboardEvent) => {
  const isForeign = /^\p{L}+$/u.test(key) && !/\p{Script=Latin}/u.test(key);
  return ((isForeign && /^Key([A-Z])$/.exec(code)?.[1]) || key).toLowerCase();
};

/** Where a letter is for something else: text, a menu, a popup. */
const ELSEWHERE =
  'input:not([type=checkbox]), textarea, select, [contenteditable], [role=menu], [role=dialog]';

/** Letters do what the calendar's bar does. */
export function useCalendarKeys(state: CalendarViewState) {
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof Element && e.target.closest(ELSEWHERE)) return;
      const letter = letterOf(e);
      const view = (Object.keys(VIEW_KEYS) as CalendarView[]).find((v) => keyOf(v) === letter);
      if (view) latest.current.setView(view);
      else if (letter === TODAY_KEY) latest.current.goToday();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
}
