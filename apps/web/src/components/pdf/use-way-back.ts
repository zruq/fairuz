import { useEffect, useState } from 'react';

/**
 * Where a link was followed from, or a search started, until the learner is back there. `inSight`
 * says whether a place is on the screen; null while nothing is.
 */
export function useWayBack<Spot extends { page: number }>(
  inSight: ((spot: Spot) => boolean) | null,
) {
  const [from, setFrom] = useState<{ spot: Spot; left: boolean } | null>(null);
  const isThere = from !== null && inSight !== null && inSight(from.spot);
  useEffect(() => {
    setFrom((now) =>
      !now || now.left === !isThere ? now : isThere ? null : { ...now, left: true },
    );
  }, [from, isThere]);
  return {
    /** Null too while it is still on the screen. */
    spot: from?.left ? from.spot : null,
    leave: (spot: Spot | null) => setFrom(spot && { spot, left: false }),
  };
}
