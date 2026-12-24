import { foldQuery } from '@fairuz/contracts';
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { NOTHING_FOUND, ScreenSearch, selectedIn } from '../../lib/find-on-screen.ts';
import { endShownMatches } from '../../lib/text-matches.ts';
import type { FindBarProps } from './find-bar.tsx';
import { useFindShortcut } from './use-find-shortcut.ts';

/**
 * Ctrl+F in a text that is on the screen as a whole, such as a note. `pane` is what is in use
 * when it is this text that somebody looks through, and has `data-has-find`. `textIn` finds the text
 * in it, which can still be on its way, or be another one later.
 */
export function useFindOnScreen({
  pane,
  textIn,
  onClosed,
}: {
  pane: RefObject<HTMLElement | null>;
  textIn: (pane: HTMLElement) => Element | null;
  /** Gives the keyboard back to the text: at the match shown, unless they went elsewhere in it. */
  onClosed: (shown: Range | null) => void;
}): {
  /** For the `FindBar`; null when nothing is looked for. */
  bar: Omit<FindBarProps, 'label'> | null;
  open: () => void;
  /** For the pane: Escape ends the search from the text as well. */
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** Ends it without taking the keyboard anywhere. */
  leave: () => void;
} {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(NOTHING_FOUND);
  const [text, setText] = useState<Element | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const search = useRef<ScreenSearch | null>(null);
  /** What was selected when it was opened. */
  const selected = useRef<Range | null>(null);
  /** They went into the text since a match was shown, so the caret stays where they put it. */
  const wentIn = useRef(false);

  // Each time, since the text comes and goes by itself.
  useLayoutEffect(() => setText(isOpen && pane.current ? textIn(pane.current) : null));

  const lookNow = useEffectEvent((now: ScreenSearch) => now.look(foldQuery(query)));
  useEffect(() => {
    if (!text) return;
    const now = new ScreenSearch(text, (next) =>
      setFound((last) =>
        last.total === next.total && last.position === next.position && last.more === next.more
          ? last
          : next,
      ),
    );
    search.current = now;
    if (selected.current) now.startAt(selected.current);
    lookNow(now);
    const onFocusIn = () => {
      wentIn.current = true;
    };
    text.addEventListener('focusin', onFocusIn);
    return () => {
      text.removeEventListener('focusin', onFocusIn);
      now.end();
      search.current = null;
      setFound(NOTHING_FOUND);
    };
  }, [text]);

  function open() {
    const root = pane.current && textIn(pane.current);
    const words = root && selectedIn(root);
    if (root) endShownMatches(root);
    selected.current = words?.range ?? null;
    if (words) {
      wentIn.current = false;
      setQuery(words.words);
      search.current?.startAt(words.range);
      search.current?.look(foldQuery(words.words));
    }
    setIsOpen(true);
    // Already open: start over.
    inputRef.current?.focus();
    inputRef.current?.select();
  }
  const leave = useCallback(() => {
    setIsOpen(false);
    // Kept, the old words would move them to a match as soon as it opens again.
    setQuery('');
  }, []);
  function close() {
    const shown = wentIn.current ? null : (search.current?.shown ?? null);
    leave();
    onClosed(shown);
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !isOpen) return;
    // A menu, or a field or a sketch in the text, has its own use for it. An editor of text says that
    // it has too, but does nothing.
    const target = event.target as HTMLElement;
    if (!event.currentTarget.contains(target)) return;
    if (target.closest('[contenteditable="false"], input, textarea')) return;
    close();
  }
  useFindShortcut(pane, open);

  return {
    bar: isOpen
      ? {
          query,
          onQuery: (next) => {
            wentIn.current = false;
            setQuery(next);
            search.current?.look(foldQuery(next));
          },
          inputRef,
          search: {
            ...found,
            active: foldQuery(query) !== '',
            done: true,
            hasText: true,
            step: (direction) => {
              wentIn.current = false;
              search.current?.step(direction);
            },
          },
          onClose: close,
        }
      : null,
    open,
    onKeyDown,
    leave,
  };
}
