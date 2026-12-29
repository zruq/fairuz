import { useLocation, useMatches } from '@tanstack/react-router';
import { useState } from 'react';

/**
 * The path of the page that is drawn. `useLocation` is ahead of it while the next page loads, and what
 * goes by that leaves the window empty for a moment.
 */
export const useShownPath = (): string =>
  useMatches({ select: (matches) => matches.at(-1)?.pathname ?? '/' });

/** The same for the whole address, for a page that goes by its hash or state. */
export function useShownLocation() {
  const path = useShownPath();
  const location = useLocation();
  const [shown, setShown] = useState(location);
  if (location === shown || location.pathname !== path) return shown;
  setShown(location);
  return location;
}
