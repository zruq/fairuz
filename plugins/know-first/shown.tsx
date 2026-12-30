import { lazy, Suspense, useState } from 'react';
import { About } from './about';
import { Line } from './line';
import type { Need } from './list';

// The coasts of the world are half a megabyte, and most books need none of them.
const PlacesMap = lazy(() => import('./places-map'));
const Chart = lazy(() => import('./chart'));

/** Something that is said right there, and shown where that is quicker. */
export function Told({ need, direction }: { need: Need; direction: 'rtl' | 'ltr' }) {
  const { name, told, places, dates, chart } = need;
  const [at, setAt] = useState<number | null>(() => {
    const first = places?.findIndex(({ about }) => about) ?? -1;
    return first < 0 ? null : first;
  });
  const place = at === null ? null : places?.[at];
  return (
    <>
      <div className={places?.length ? 'know-first-world' : undefined}>
        <div>
          <h3>
            <Line>{name}</Line>
          </h3>
          {told ? (
            <div className="know-first-told">
              <Line>{told}</Line>
            </div>
          ) : null}
          {place ? (
            <p aria-live="polite" className="know-first-told">
              <About place={place} />
            </p>
          ) : null}
        </div>
        {places?.length ? (
          <Suspense fallback={<div className="know-first-map" style={{ aspectRatio: '1' }} />}>
            <PlacesMap
              name={name}
              direction={direction}
              places={places}
              shown={at}
              onShow={setAt}
            />
          </Suspense>
        ) : null}
      </div>
      {dates?.length ? (
        <ol className="know-first-dates">
          {dates.map(({ when, what }) => (
            <li key={when + what}>
              <b>
                <bdi>{when}</bdi>
              </b>
              <Line>{what}</Line>
            </li>
          ))}
        </ol>
      ) : null}
      {chart ? (
        <Suspense fallback={null}>
          <Chart chart={chart} />
        </Suspense>
      ) : null}
    </>
  );
}
