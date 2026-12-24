import { useMemo } from 'react';
import type { Place } from './list';
import { drawMap } from './map-frame';
import { labelSides } from './place-labels';
import { useWidth } from './use-width';

/**
 * Places on the coast around them. The tutor says where they are, and the app draws it. It
 * shows no borders: those of another time are not known here, and today's would mislead.
 */
export default function PlacesMap({
  places,
  shown,
  onShow,
}: {
  places: readonly Place[];
  /** The one that is told about beside it. */
  shown: number | null;
  onShow: (index: number) => void;
}) {
  const { ref, width: room } = useWidth<HTMLDivElement>();
  const { width, height, coast, points } = useMemo(
    () => drawMap(places, room ?? undefined),
    [places, room],
  );
  const sides = useMemo(
    () =>
      labelSides(
        points.map((point, i) => ({ ...point, name: places[i]!.name })),
        { width, height },
      ),
    [points, places, width, height],
  );
  return (
    // A map is not turned round in Arabic.
    <div
      ref={ref}
      dir="ltr"
      className="know-first-map"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden>
        <path d={coast} />
      </svg>
      {places.map((place, i) => {
        const { x, y } = points[i]!;
        const at = { left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` };
        const inside = (
          <>
            <i aria-hidden />
            <bdi>{place.name}</bdi>
          </>
        );
        return place.about ? (
          <button
            key={place.name}
            type="button"
            data-side={sides[i]}
            aria-pressed={shown === i}
            style={at}
            onClick={() => onShow(i)}
          >
            {inside}
          </button>
        ) : (
          <span key={place.name} data-side={sides[i]} style={at}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}
