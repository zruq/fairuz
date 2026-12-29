import { type ReactNode, useEffect, useRef } from 'react';
import type { TextDirection } from '../../i18n/i18n.ts';
import { prefersStill } from '../chat/use-chat-place.ts';
import './running-text.css';

/** For who only passes over it. */
const WAIT_MS = 400;
/** To read the beginning first. */
const FIRST_MS = 1200;
/** At its end. */
const REST_MS = 1100;
/** In pixels per second: slow enough to read along. */
const SPEED = 45;
const LEAST_MS = 450;
/** What moves for longer has to be asked for (WCAG 2.2.2). */
const MOST_BY_ITSELF_MS = 5000;
const FADE = 14;

/** What the pointer or the keyboard is on, for the words in it to run. */
const ROW = 'button, a, [data-running-row]';

/**
 * Words on one line. Where they do not fit they end in “…”, and run past when the pointer or the
 * keyboard comes to their row: to the end, and back. Once each time, as nobody can read or write beside
 * something that goes on moving, and a pointer is often left lying where it is.
 */
export function RunningText({
  dir = 'auto',
  isNew = false,
  children,
}: {
  /** Where `auto` cannot tell, as with a `<bdi>` in it. */
  dir?: TextDirection | 'auto' | undefined;
  /**
   * They run once by themselves, when they come in, unless they would run for long. Give others
   * another `key`.
   */
  isNew?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const words = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const [line, text] = [box.current!, words.current!];
    const row = line.closest<HTMLElement>(ROW) ?? line;
    let timer = 0;
    let first = 0;
    let running: Animation[] = [];
    let isByItself = false;

    const rest = () => {
      for (const each of running) each.cancel();
      running = [];
      delete line.dataset.running;
    };
    const run = (byItself: boolean) => {
      if (running.length > 0) return;
      // Asked now: a row can have less room with the pointer on it.
      const over = text.offsetWidth - line.clientWidth;
      if (over < 1 || prefersStill()) return;
      const there = Math.max(LEAST_MS, (over / SPEED) * 1000);
      const back = Math.max(LEAST_MS, there / 2);
      const duration = there + REST_MS + back;
      if (byItself && duration > MOST_BY_ITSELF_MS) return;
      isByItself = byItself;
      line.dataset.running = '';
      const isRtl = getComputedStyle(line).direction === 'rtl';
      const fade = `${Math.min(FADE, over)}px`;
      const [behind, ahead] = isRtl
        ? (['--fairuz-fade-end', '--fairuz-fade-start'] as const)
        : (['--fairuz-fade-start', '--fairuz-fade-end'] as const);
      const frames = (atStart: Keyframe, atEnd: Keyframe): Keyframe[] => [
        { ...atStart, offset: 0 },
        { ...atEnd, offset: there / duration },
        { ...atEnd, offset: (there + REST_MS) / duration },
        { ...atStart, offset: 1 },
      ];
      running = [
        text.animate(
          frames({ translate: '0px' }, { translate: `${isRtl ? over : -over}px` }),
          duration,
        ),
        line.animate(
          frames({ [behind]: '0px', [ahead]: fade }, { [behind]: fade, [ahead]: '0px' }),
          duration,
        ),
      ];
      running[0]!.onfinish = rest;
    };
    const start = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => run(false), WAIT_MS);
    };
    const leave = () => {
      window.clearTimeout(timer);
      // What runs by itself was not begun by the pointer, nor ends with it.
      if (running.length === 0 || isByItself) return;
      const { translate } = getComputedStyle(text);
      rest();
      line.dataset.running = '';
      running = [text.animate([{ translate }, { translate: '0px' }], 180)];
      running[0]!.onfinish = rest;
    };
    const onFocus = (e: FocusEvent) => {
      if ((e.target as Element).matches(':focus-visible')) start();
    };

    row.addEventListener('pointerenter', start);
    row.addEventListener('pointerleave', leave);
    row.addEventListener('focusin', onFocus);
    row.addEventListener('focusout', leave);
    if (isNew) first = window.setTimeout(() => run(true), FIRST_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(first);
      rest();
      row.removeEventListener('pointerenter', start);
      row.removeEventListener('pointerleave', leave);
      row.removeEventListener('focusin', onFocus);
      row.removeEventListener('focusout', leave);
    };
  }, [isNew]);

  return (
    <bdi ref={box} dir={dir} className="fairuz-title-line running-text">
      <span ref={words}>{children}</span>
    </bdi>
  );
}
