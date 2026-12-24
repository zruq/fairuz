import { useEffect, useState } from 'react';

/**
 * Pixels of the screen for one of CSS. It changes with the size of the interface, and when the
 * window goes to another screen, which may leave the size of the window as it is.
 */
export function useDensity(): number {
  const [density, setDensity] = useState(window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${density}dppx)`);
    const look = () => setDensity(window.devicePixelRatio);
    look();
    query.addEventListener('change', look);
    window.addEventListener('resize', look);
    return () => {
      query.removeEventListener('change', look);
      window.removeEventListener('resize', look);
    };
  }, [density]);
  return density;
}
