import { useEffect, useState } from 'react';

/** Height for a width of 1, of the pictures that were loaded since the window opened. */
const loaded = new Map<string, number>();
/** Those that could not be. */
const failed = new Set<string>();

/**
 * The picture of a page, for places that are opened again and again. What was found out about it the
 * last time is known from the start, so nothing blinks: one that was loaded is still in memory, and
 * one that is missing is asked for once more behind what stands in for it.
 */
export function usePicture(src: string | null) {
  const [aspect, setAspect] = useState(() => (src && loaded.get(src)) || null);
  const [isMissing, setMissing] = useState(() => src !== null && failed.has(src));

  useEffect(() => {
    if (!src || !failed.has(src)) return;
    const again = new Image();
    again.onload = () => {
      failed.delete(src);
      setMissing(false);
    };
    again.src = src;
    return () => {
      again.onload = null;
    };
  }, [src]);

  return {
    aspect,
    isMissing: src === null || isMissing,
    /** For the `<img>`. */
    img: {
      // With `lazy` one that is in memory would still come a moment late.
      loading: aspect === null ? ('lazy' as const) : ('eager' as const),
      onLoad: ({ currentTarget }: { currentTarget: HTMLImageElement }) => {
        const { naturalWidth, naturalHeight } = currentTarget;
        const height = naturalHeight / Math.max(1, naturalWidth);
        if (src) loaded.set(src, height);
        setAspect(height);
      },
      onError: () => {
        if (src) failed.add(src);
        setMissing(true);
      },
    },
  };
}
