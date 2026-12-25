import { type RefObject, useLayoutEffect, useState } from 'react';

/** How many things of this width stand beside each other in an element. */
export function useFits(ref: RefObject<HTMLElement | null>, width: number): number {
  const [fits, setFits] = useState(1);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const read = () => setFits(Math.max(1, Math.floor((element.clientWidth + 22) / width)));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, [ref, width]);
  return fits;
}
