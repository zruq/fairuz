import type { Reaction } from '@fairuz/contracts';
import { type SVGProps, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { type Cut, frameOf, PARTS, play } from '@fairuz/brand';
import '@fairuz/brand/reacting-mark.css';

export interface ReactingMarkProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
  cut?: Cut;
  reaction: Reaction;
  /** By `performance.now()`. One that began before this was on screen goes on from there. */
  startsAt: number;
  onEnd: () => void;
}

/**
 * The Fairuz mark playing a reaction: it is the logo before and after, and has `data-playing`
 * in between.
 */
export function ReactingMark({
  size = 18,
  cut = size >= 40 ? 'display' : 'text',
  reaction,
  startsAt,
  onEnd,
  className = '',
  ...props
}: ReactingMarkProps) {
  const root = useRef<SVGSVGElement>(null);
  const ended = useEffectEvent(onEnd);

  useLayoutEffect(() => {
    if (!root.current) return;
    return play(root.current, { reaction, cut, startsAt, onEnd: () => ended() });
  }, [reaction, startsAt, cut]);

  const { arc, nuqta } = frameOf(null, 0, cut);
  const rest: Record<string, string> = { arc, nuqta };
  return (
    <svg
      ref={root}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
      fill="currentColor"
      className={`reacting-mark ${className}`}
      {...props}
    >
      {PARTS.map((part, i) => (
        <path key={i} data-part={part} d={rest[part]} />
      ))}
    </svg>
  );
}
