import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import './frame.css';

export interface StripPage<T extends string> {
  id: T;
  name: string;
}

/** A page with an address of its own draws the strip anew, and the arrows go on from its tab there. */
let isByKeyboard = false;

/** The strip of a page outside of projects: its parts as tabs, and what can be done at its end. */
export function PageStrip<T extends string>({
  label,
  pages,
  current,
  onPage,
  children,
}: {
  label: string;
  pages: readonly StripPage<T>[];
  current: T;
  onPage: (id: T) => void;
  /** Buttons. */
  children?: ReactNode;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isByKeyboard) return;
    isByKeyboard = false;
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [current]);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const isRtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const by = { ArrowRight: isRtl ? -1 : 1, ArrowLeft: isRtl ? 1 : -1 }[e.key];
    const at = pages.findIndex(({ id }) => id === current);
    const next =
      e.key === 'Home'
        ? pages[0]
        : e.key === 'End'
          ? pages.at(-1)
          : by
            ? pages[(at + by + pages.length) % pages.length]
            : undefined;
    if (!next || next.id === current) return;
    e.preventDefault();
    isByKeyboard = true;
    onPage(next.id);
  };
  return (
    <div className="frame-strip">
      <div ref={tabs} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {pages.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === current}
            tabIndex={id === current ? 0 : -1}
            onClick={() => onPage(id)}
            className="frame-tab"
          >
            <bdi>{name}</bdi>
          </button>
        ))}
      </div>
      {children ? <div className="frame-end">{children}</div> : null}
    </div>
  );
}
