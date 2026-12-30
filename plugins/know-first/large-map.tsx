import { Dialog, Icon, useWords } from 'fairuz';
import { useMemo } from 'react';
import { About } from './about';
import { MinusIcon } from './icons';
import { LargeCoast } from './large-coast';
import { Line } from './line';
import { drawLargeMap } from './map-frame';
import { placed } from './map-zoom';
import { type Box, placeNames, type Point } from './place-labels';
import { PlaceOnMap } from './place-on-map';
import type { PlacesMapProps } from './places-map';
import { useMapZoom } from './use-map-zoom';
import { useSize } from './use-size';
import * as words from './words';

/** The names are set larger than on the small map. */
const NAMES = 1.15;
/** About as much as the title takes, with two lines on a place. */
const TITLE = { width: 340, height: 130 };

/** The map over the window, to come closer to. */
export function LargeMap({ onClose, ...props }: PlacesMapProps & { onClose: () => void }) {
  const { say } = useWords();
  return (
    <Dialog title={props.name} onClose={onClose} next={{ isLarge: true }}>
      <Room {...props} />
      <div dir={props.direction} className="know-first-corner know-first-close">
        <button
          type="button"
          aria-label={say(words.close)}
          title={say(words.close)}
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </Dialog>
  );
}

/** What there is for the map. It is measured in here, as a dialog has nothing in it at first. */
function Room(props: PlacesMapProps) {
  const { ref, size } = useSize<HTMLDivElement>();
  return (
    <div ref={ref} dir={props.direction} className="know-first-large">
      {size && size.width > 0 && size.height > 0 ? <Closer {...props} size={size} /> : null}
    </div>
  );
}

/** The corner for the title: at the top, unless there are places and fewer of them at the bottom. */
function titleBox(
  points: readonly Point[],
  { width, height }: { width: number; height: number },
  direction: 'rtl' | 'ltr',
): Box & { isBelow: boolean } {
  const left = direction === 'rtl' ? width - TITLE.width : 0;
  const right = left + TITLE.width;
  const above = { left, right, top: 0, bottom: TITLE.height };
  const below = { left, right, top: height - TITLE.height, bottom: height };
  const under = (box: Box) =>
    points.filter(
      ({ x, y }) => x > box.left - 8 && x < box.right + 8 && y > box.top - 8 && y < box.bottom + 8,
    ).length;
  const isBelow = under(below) < under(above);
  return { ...(isBelow ? below : above), isBelow };
}

function Closer({
  name,
  direction,
  places,
  shown,
  onShow,
  size,
}: PlacesMapProps & { size: { width: number; height: number } }) {
  const { say } = useWords();
  const { width, height } = size;
  const { rings, points, most } = useMemo(() => drawLargeMap(places, size), [places, size]);
  const title = useMemo(() => titleBox(points, size, direction), [points, size, direction]);
  const map = useMapZoom({ width, height, most });
  const { view, glides } = map;
  const { zoom } = view;
  // By how close it is alone, so that no name changes its side while the map is moved.
  const named = useMemo(
    () =>
      placeNames(
        points.map(({ x, y }, i) => ({ x: x * zoom, y: y * zoom, name: places[i]!.name })),
        { width: width * zoom, height: height * zoom },
        // Once they come closer, the title is over another part of the map.
        { taken: zoom === 1 ? [title] : [], first: shown, scale: NAMES },
      ),
    [points, places, width, height, zoom, title, shown],
  );
  const place = shown === null ? null : places[shown];
  return (
    <>
      <div
        ref={map.ref}
        {...map.handlers}
        dir="ltr"
        role="group"
        aria-label={name}
        // For the arrows, + and −.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        data-glides={glides || undefined}
        className="know-first-map"
      >
        <LargeCoast width={width} height={height} rings={rings} view={view} glides={glides} />
        {places.map((one, i) => {
          const point = points[i]!;
          const { x, y } = placed(view, point);
          return (
            <PlaceOnMap
              key={one.name}
              place={one}
              named={named[i]!}
              isShown={shown === i}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              onShow={() => onShow(i)}
              onReach={() => map.show(point)}
            />
          );
        })}
      </div>
      <div className="know-first-title" data-below={title.isBelow || undefined}>
        <h2>
          <Line>{name}</Line>
        </h2>
        <p aria-live="polite">{place?.about ? <About place={place} /> : null}</p>
      </div>
      <div className="know-first-corner know-first-zoom">
        {map.canGoFurther ? (
          <button type="button" onClick={map.showWhole}>
            {say(words.wholeMap)}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={say(words.further)}
          title={say(words.further)}
          disabled={!map.canGoFurther}
          onClick={map.goFurther}
        >
          <MinusIcon size={16} />
        </button>
        <button
          type="button"
          aria-label={say(words.closer)}
          title={say(words.closer)}
          disabled={!map.canGoCloser}
          onClick={map.goCloser}
        >
          <Icon name="add" size={16} />
        </button>
      </div>
    </>
  );
}
