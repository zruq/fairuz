import { useWords } from 'fairuz';
import { useMemo, useState } from 'react';
import { Coast } from './coast';
import { LargerIcon } from './icons';
import { LargeMap } from './large-map';
import type { Place } from './list';
import { drawMap } from './map-frame';
import { placeNames } from './place-labels';
import { PlaceOnMap } from './place-on-map';
import { useSize } from './use-size';
import * as words from './words';

export interface PlacesMapProps {
  /** What it shows, in the tutor's words. */
  name: string;
  /** The way those run. */
  direction: 'rtl' | 'ltr';
  places: readonly Place[];
  /** The one that is told about beside it. */
  shown: number | null;
  onShow: (index: number) => void;
}

/** What the corner with the button for a larger one takes. */
const CORNER = 34;

/**
 * Places on the coast around them. The tutor says where they are, and the app draws it. It
 * shows no borders: those of another time are not known here, and today's would mislead.
 */
export default function PlacesMap(props: PlacesMapProps) {
  const { direction, places, shown, onShow } = props;
  const { say } = useWords();
  const { ref, size } = useSize<HTMLDivElement>();
  const [isLarge, setIsLarge] = useState(false);
  const room = size?.width;
  const { width, height, coast, points } = useMemo(() => drawMap(places, room), [places, room]);
  const named = useMemo(() => {
    const left = direction === 'rtl' ? 0 : width - CORNER;
    return placeNames(
      points.map((point, i) => ({ ...point, name: places[i]!.name })),
      { width, height },
      { taken: [{ left, top: 0, right: left + CORNER, bottom: CORNER }], first: shown },
    );
  }, [points, places, width, height, direction, shown]);
  return (
    // A map is not turned round in Arabic.
    <div
      ref={ref}
      dir="ltr"
      className="know-first-map"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <button
        type="button"
        dir={direction}
        aria-label={say(words.largerMap)}
        title={say(words.largerMap)}
        className="know-first-larger"
        onClick={() => setIsLarge(true)}
      >
        <Coast width={width} height={height} coast={coast} />
        <span>
          <LargerIcon size={16} />
        </span>
      </button>
      {places.map((place, i) => {
        const { x, y } = points[i]!;
        return (
          <PlaceOnMap
            key={place.name}
            place={place}
            named={named[i]!}
            isShown={shown === i}
            style={{ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` }}
            onShow={() => onShow(i)}
          />
        );
      })}
      {isLarge ? <LargeMap {...props} onClose={() => setIsLarge(false)} /> : null}
    </div>
  );
}
