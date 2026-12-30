import { useLayoutEffect, useRef, useState } from 'react';

/**
 * For something that has more than one place, such as a field that can be made large: drawn into this
 * with `createPortal`, it stays the same one wherever `MovablePlace` puts it. What was written can still
 * be undone then, and the cursor stays where it was.
 */
export function useMovable(): HTMLElement {
  const [node] = useState(() => document.createElement('div'));
  return node;
}

/** Where it is now. There is one of these at a time. */
export function MovablePlace({ node, className }: { node: HTMLElement; className?: string }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    place.current?.append(node);
  }, [node]);
  return <div ref={place} className={className} />;
}
