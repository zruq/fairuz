import type { CSSProperties } from 'react';
import { STONE } from './icons';
import type { Place } from './list';
import type { NamedPlace } from './place-labels';

/**
 * A place with its name. One that the tutor says something about has a stone, as a passage with a
 * note does, and can be pressed. One that is only there has a dot.
 */
export function PlaceOnMap({
  place,
  named: { side, isCrowded },
  isShown,
  style,
  onShow,
  onReach,
}: {
  place: Place;
  named: NamedPlace;
  /** The one that is told about beside the map. */
  isShown: boolean;
  /** Where the point is. */
  style: CSSProperties;
  onShow: () => void;
  /** Somebody came to it with the keyboard. */
  onReach?: () => void;
}) {
  const all = {
    className: 'know-first-place',
    'data-side': side,
    'data-crowded': isCrowded || undefined,
    style,
    children: (
      <>
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          {place.about ? <path d={STONE} /> : <circle cx={8} cy={8} r={2.75} />}
        </svg>
        <bdi>{place.name}</bdi>
      </>
    ),
  };
  if (!place.about) return <span {...all} />;
  return (
    <button
      {...all}
      type="button"
      aria-pressed={isShown}
      onClick={onShow}
      onFocus={(event) => {
        if (event.currentTarget.matches(':focus-visible')) onReach?.();
      }}
    />
  );
}
