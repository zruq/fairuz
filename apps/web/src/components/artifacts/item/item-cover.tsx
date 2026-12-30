import { type ReactNode, type Ref, useLayoutEffect, useRef } from 'react';
import { directionOfText } from '../../../lib/text-direction.ts';
import { MathLabel } from '../../chat/tokens/math-label.tsx';
import './item.css';

/**
 * The head of a saved item. What is about the item as a whole is on the ink, and what is in
 * it on the paper under it. The tools stay at the top while the item is scrolled.
 */
export function ItemCover({
  ref,
  title,
  hint,
  naming,
  about,
  end,
  menu,
  closed,
  tools,
  isAlone = false,
  label,
}: {
  ref?: Ref<HTMLElement>;
  title: string;
  /** Shown under the pointer on the title. */
  hint?: string;
  /** A field in the place of the title, while it is renamed. */
  naming?: ReactNode;
  /** What it covers, in a few quiet words. */
  about?: ReactNode;
  /** Beside the title, such as a score. */
  end?: ReactNode;
  menu: ReactNode;
  /** What stands on it while the item is closed, with its paper out of sight. */
  closed?: ReactNode;
  tools?: ReactNode;
  /** Nothing joins it, as with the cards of a quiz. */
  isAlone?: boolean;
  /** Says what it is, when it takes the focus. */
  label?: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const hasTools = Boolean(tools);
  // They take as many lines as they need, and what is scrolled to has to stop under them.
  useLayoutEffect(() => {
    const stage = bar.current?.closest<HTMLElement>('.item-stage');
    if (!stage || !bar.current) return;
    const { current: element } = bar;
    const measure = () => stage.style.setProperty('--item-tools', `${element.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      stage.style.removeProperty('--item-tools');
    };
  }, [hasTools]);
  return (
    <>
      <header
        ref={ref}
        role={label ? 'region' : undefined}
        aria-label={label}
        data-alone={(isAlone && !tools) || undefined}
        className="fairuz-on-ink item-cover"
      >
        <div dir={directionOfText(title)} className="item-cover-words">
          {naming ?? (
            <h1 title={hint}>
              <bdi>
                <MathLabel text={title} />
              </bdi>
            </h1>
          )}
          {about ? <div className="item-cover-about">{about}</div> : null}
        </div>
        {end}
        {menu}
      </header>
      {closed ? <div className="fairuz-on-ink item-closed">{closed}</div> : null}
      {tools ? (
        <div ref={bar} data-alone={isAlone || undefined} className="fairuz-on-ink item-tools">
          {tools}
        </div>
      ) : null}
    </>
  );
}
