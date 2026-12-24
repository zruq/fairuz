import type { Place } from './list';
import { geoEqualEarth, geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/land-50m.json';

/** The coasts of the world, from Natural Earth (public domain). */
const world = atlas as unknown as Parameters<typeof feature>[0];

export const MAP_WIDTH = 260;
/** Narrower than this, it is only made smaller. */
const LEAST_WIDTH = 160;
const MIN_HEIGHT = 170;
const MAX_HEIGHT = 290;
/** Room around the places, for their names and to see where in the world this is. */
const EDGE = 44;
/** A single town still shows the coast around it. */
const LEAST_DEGREES = 7;
/** From here on it is a map of the world, and shows it as large as it is. */
const WORLD_DEGREES = 110;

const RADIANS = Math.PI / 180;

/** The middle of the places, also where they lie on both sides of the date line. */
export function middleLongitude(places: readonly Pick<Place, 'lon'>[]): number {
  const x = places.reduce((sum, { lon }) => sum + Math.cos(lon * RADIANS), 0);
  const y = places.reduce((sum, { lon }) => sum + Math.sin(lon * RADIANS), 0);
  return Math.abs(x) + Math.abs(y) < 1e-6 ? 0 : Math.atan2(y, x) / RADIANS;
}

const fromMiddle = (lon: number, middle: number): number => ((lon - middle + 540) % 360) - 180;

export interface MapDrawing {
  width: number;
  height: number;
  coast: string;
  points: { x: number; y: number }[];
}

/** The coast around some places, and where they are on it. */
export function drawMap(
  places: readonly Pick<Place, 'lat' | 'lon'>[],
  room = MAP_WIDTH,
): MapDrawing {
  const width = Math.max(LEAST_WIDTH, Math.min(MAP_WIDTH, room));
  const middle = middleLongitude(places);
  const west = Math.min(...places.map(({ lon }) => fromMiddle(lon, middle)));
  const east = Math.max(...places.map(({ lon }) => fromMiddle(lon, middle)));
  const south = Math.min(...places.map(({ lat }) => lat));
  const north = Math.max(...places.map(({ lat }) => lat));
  const isWorld = east - west > WORLD_DEGREES;
  const projection: GeoProjection = (isWorld ? geoEqualEarth() : geoMercator()).rotate([
    -middle,
    0,
  ]);
  const wide = Math.max(
    0,
    LEAST_DEGREES / Math.cos(((north + south) / 2) * RADIANS) - (east - west),
  );
  const high = Math.max(0, LEAST_DEGREES - (north - south));
  const corners: [number, number][] = [
    [middle + west - wide / 2, Math.max(-84, south - high / 2)],
    [middle + east + wide / 2, Math.min(84, north + high / 2)],
  ];
  const around = { type: 'MultiPoint' as const, coordinates: corners };

  projection.fitWidth(width - 2 * EDGE, around);
  const [[, top], [, bottom]] = geoPath(projection).bounds(around);
  const height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, bottom - top + 2 * EDGE)));
  projection.fitExtent(
    [
      [EDGE, EDGE],
      [width - EDGE, height - EDGE],
    ],
    around,
  );
  projection.clipExtent([
    [0, 0],
    [width, height],
  ]);
  return {
    width,
    height,
    coast: geoPath(projection).digits(1)(feature(world, world.objects.land!)) ?? '',
    points: places.map(({ lon, lat }) => {
      const [x, y] = projection([lon, lat]) ?? [0, 0];
      return { x, y };
    }),
  };
}
