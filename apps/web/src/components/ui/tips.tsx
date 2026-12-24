import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const WAIT_MS = 500;
/** Going along a tool bar, the next tip opens at once. */
const WARM_MS = 300;
const GAP = 6;
const EDGE = 8;

interface Tip {
  text: string;
  /** What it names; a point where that is large. */
  box: { left: number; top: number; width: number; height: number };
}

/** The keys that a title ends with, such as "Settings (Ctrl+,)", apart from its words. */
export function splitKeys(title: string): { words: string; keys: string | null } {
  const found = /^(.*\S)\s*\(((?:(?:Ctrl|Alt|Shift)\+|[⌘⌥⇧⌃])+\S+)\)$/su.exec(title);
  return found ? { words: found[1]!, keys: found[2]! } : { words: title, keys: null };
}

/**
 * Shows every `title` in the app's own look (styles/controls.css), also for the keyboard. A part
 * only sets `title`: while the pointer is on it the attribute is away, so the browser shows none.
 */
export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let on: Element | null = null;
    let title = '';
    let isTaken = false;
    let isOpen = false;
    let timer = 0;
    let closedAt = -Infinity;
    let pointer: { x: number; y: number } | null = null;

    // "Copy" turns into "Copied" with the pointer still on it.
    const renamed = new MutationObserver(() => {
      const next = on?.getAttribute('title');
      if (!next) return;
      title = next;
      if (isTaken) on?.removeAttribute('title');
      if (isOpen) open();
    });

    function open() {
      if (!on?.isConnected) return leave();
      const rect = on.getBoundingClientRect();
      const isLarge = rect.width > 240 || rect.height > 60;
      const box =
        isLarge && pointer
          ? { left: pointer.x, top: pointer.y, width: 0, height: 14 }
          : { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      isOpen = true;
      setTip({ text: title, box });
    }
    function close() {
      window.clearTimeout(timer);
      if (!isOpen) return;
      isOpen = false;
      closedAt = performance.now();
      setTip(null);
    }
    function leave() {
      close();
      renamed.disconnect();
      if (isTaken && on && !on.hasAttribute('title')) on.setAttribute('title', title);
      on = null;
      isTaken = false;
    }
    function enter(element: Element, text: string) {
      on = element;
      title = text;
      isTaken = pointer !== null && element.hasAttribute('title');
      if (isTaken) element.removeAttribute('title');
      renamed.observe(element, { attributes: true, attributeFilter: ['title'] });
      timer = window.setTimeout(open, performance.now() - closedAt < WARM_MS ? 0 : WAIT_MS);
    }

    /** What the target is part of that has a name to show. */
    function named(target: EventTarget | null): [Element, string] | null {
      if (!(target instanceof Element)) return null;
      const titled = target.closest('[title]');
      const title = titled?.getAttribute('title');
      if (titled) return title ? [titled, title] : null;
      // In a bar with no room for its words, a button is named by the words it hides.
      const cut = target.closest('[data-tight] button');
      return cut?.textContent ? [cut, cut.textContent] : null;
    }

    function onPointerOver(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      pointer = { x: event.clientX, y: event.clientY };
      const next = named(event.target);
      const isInside = on !== null && event.target instanceof Node && on.contains(event.target);
      if (isInside && (!next || !on!.contains(next[0]))) return;
      leave();
      if (next) enter(...next);
    }
    function onPointerMove(event: PointerEvent) {
      pointer = { x: event.clientX, y: event.clientY };
    }
    function onPointerOut(event: PointerEvent) {
      if (event.relatedTarget === null) leave();
    }
    function onFocus(event: FocusEvent) {
      const target = event.target;
      if (!(target instanceof Element) || !target.matches(':focus-visible')) return;
      const next = named(target);
      if (next?.[0] !== target) return;
      leave();
      pointer = null;
      enter(...next);
    }
    function onBlur(event: FocusEvent) {
      if (event.target === on) leave();
    }

    const options = { capture: true, passive: true };
    document.addEventListener('pointerover', onPointerOver, options);
    document.addEventListener('pointermove', onPointerMove, options);
    document.addEventListener('pointerout', onPointerOut, options);
    document.addEventListener('focusin', onFocus, options);
    document.addEventListener('focusout', onBlur, options);
    // Pressed, or moved away under the pointer: it stays closed until the pointer comes again.
    const closers = ['pointerdown', 'keydown', 'scroll', 'wheel', 'dragstart'] as const;
    for (const type of closers) document.addEventListener(type, close, options);
    window.addEventListener('blur', leave);
    return () => {
      leave();
      document.removeEventListener('pointerover', onPointerOver, options);
      document.removeEventListener('pointermove', onPointerMove, options);
      document.removeEventListener('pointerout', onPointerOut, options);
      document.removeEventListener('focusin', onFocus, options);
      document.removeEventListener('focusout', onBlur, options);
      for (const type of closers) document.removeEventListener(type, close, options);
      window.removeEventListener('blur', leave);
    };
  }, []);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !tip) return;
    const { box } = tip;
    const { offsetWidth: width, offsetHeight: height } = element;
    const below = box.top + box.height + GAP;
    const top = below + height + EDGE > window.innerHeight ? box.top - GAP - height : below;
    const left = box.left + box.width / 2 - width / 2;
    const last = window.innerWidth - width - EDGE;
    element.style.top = `${Math.max(EDGE, top)}px`;
    element.style.left = `${Math.max(EDGE, Math.min(left, last))}px`;
  }, [tip]);

  if (!tip) return null;
  const { words, keys } = splitKeys(tip.text);
  return createPortal(
    // The name is already said by what it belongs to.
    <div ref={ref} aria-hidden className="fairuz-tip">
      <span dir="auto">{words}</span>
      {keys ? <kbd dir="ltr">{keys}</kbd> : null}
    </div>,
    document.body,
  );
}
