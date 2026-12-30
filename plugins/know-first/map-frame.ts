import type { Place } from './list';
import { geoEqualEarth, geoIdentity, geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/land-50m.json';

/** The coasts of the world, from Natural Earth (public domain). */
const world = atlas as unknown as Parameters<typeof feature>[0];
const land = feature(world, world.objects.land!);
const LANDS = ('features' in land ? land.features : [land]).flatMap(({ geometry }) =>
  geometry.type === 'MultiPolygon'
    ? geometry.coordinates
    : geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : [],
);

export const MAP_WIDTH = 260;
/** An island smaller than this, in square pixels, is a speck with lines around it. */
const LEAST_LAND = 4;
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
/** The middle of the map of the world that people know, which ends in the Bering Strait. */
const USUAL_MIDDLE = 11;
/** A place needs this much of the world on either side of it. */
const FROM_THE_END = 15;

/** The coast goes on past the frame, so that no line follows the edge of that. */
const BEYOND = 40;

/** The same for the large map. */
const LARGE_EDGE = 90;
const LARGE_LEAST_DEGREES = 12;
/** Closer than this, in pixels for a degree, the coasts are only straight lines. */
const CLOSEST = 100;
/** There is something to come closer to on any map, also on one of a single town. */
const LEAST_ZOOM = 3;

const RADIANS = Math.PI / 180;

/**
 * The middle of the places, also where they lie on both sides of the date line. The map ends on the
 * other side of the world, so that is where the most room between two of them is.
 */
export function middleLongitude(places: readonly Pick<Place, 'lon'>[]): number {
  const around = places.map(({ lon }) => (lon + 360) % 360).sort((a, b) => a - b);
  let [most, middle] = [0, 0];
  for (const [i, lon] of around.entries()) {
    const next = around[i + 1] ?? around[0]! + 360;
    if (next - lon <= most) continue;
    most = next - lon;
    middle = (lon + next) / 2 - 180;
  }
  return ((middle + 540) % 360) - 180;
}

const fromMiddle = (lon: number, middle: number): number => ((lon - middle + 540) % 360) - 180;

interface Drawn {
  width: number;
  height: number;
  rings: Rings;
  points: { x: number; y: number }[];
}
export interface MapDrawing extends Omit<Drawn, 'rings'> {
  /** As the path of an SVG. */
  coast: string;
}

/** What they are on, turned so that they are in the middle, and the corners of what to show. */
function around(places: readonly Pick<Place, 'lat' | 'lon'>[], leastDegrees: number) {
  const spanFrom = (middle: number) => {
    const all = places.map(({ lon }) => fromMiddle(lon, middle));
    return { middle, west: Math.min(...all), east: Math.max(...all) };
  };
  const closest = spanFrom(middleLongitude(places));
  const usual = spanFrom(USUAL_MIDDLE);
  const isWorld = closest.east - closest.west > WORLD_DEGREES;
  const isUsual = isWorld && Math.max(-usual.west, usual.east) < 180 - FROM_THE_END;
  const { middle, west, east } = isUsual ? usual : closest;
  const south = Math.min(...places.map(({ lat }) => lat));
  const north = Math.max(...places.map(({ lat }) => lat));
  const projection: GeoProjection = (isWorld ? geoEqualEarth() : geoMercator()).rotate([
    -middle,
    0,
  ]);
  const wide = Math.max(
    0,
    leastDegrees / Math.cos(((north + south) / 2) * RADIANS) - (east - west),
  );
  const high = Math.max(0, leastDegrees - (north - south));
  const corners: [number, number][] = [
    [middle + west - wide / 2, Math.max(-84, south - high / 2)],
    [middle + east + wide / 2, Math.min(84, north + high / 2)],
  ];
  return { projection, corners: { type: 'MultiPoint' as const, coordinates: corners } };
}

/** The coasts in a frame: closed lines, each from point to point. */
export type Rings = [x: number, y: number][][];

/** What d3 draws on. It draws lines alone here. */
function collector(onRing: (ring: Rings[number]) => void) {
  let ring: Rings[number] = [];
  return {
    beginPath: () => undefined,
    arc: () => undefined,
    moveTo: (x: number, y: number) => void (ring = [[x, y]]),
    lineTo: (x: number, y: number) => void ring.push([x, y]),
    closePath: () => {
      if (ring.length > 2) onRing([...ring, ring[0]!]);
    },
  };
}

/** Fits the corners into a frame, with room around them, and draws all that is in it. */
function drawn(
  places: readonly Pick<Place, 'lat' | 'lon'>[],
  { projection, corners }: ReturnType<typeof around>,
  {
    width,
    height,
    edge,
    leastLand = 0,
  }: { width: number; height: number; edge: number; leastLand?: number },
): Drawn {
  projection.fitExtent(
    [
      [edge, edge],
      [width - edge, height - edge],
    ],
    corners,
  );
  projection.clipExtent([
    [-BEYOND, -BEYOND],
    [width + BEYOND, height + BEYOND],
  ]);
  const area = geoPath(projection);
  const seen = LANDS.filter(
    (coordinates) => area.area({ type: 'Polygon', coordinates }) > leastLand,
  );
  const rings: Rings = [];
  geoPath(
    projection,
    collector((ring) => rings.push(ring)),
  )({ type: 'MultiPolygon', coordinates: seen });
  return {
    width,
    height,
    rings,
    points: places.map(({ lon, lat }) => {
      const [x, y] = projection([lon, lat]) ?? [0, 0];
      return { x, y };
    }),
  };
}

/** The coasts as they are in the frame of a map that somebody came closer to. */
export function shoreIn(
  rings: Rings,
  { zoom, x, y }: { zoom: number; x: number; y: number },
  { width, height }: { width: number; height: number },
  {
    around,
    leastStep,
    leastIsland,
  }: {
    /** How much of it to have around the frame. */
    around: number;
    /** What is smaller than these is left out, in pixels. */
    leastStep: number;
    leastIsland: number;
  },
): Path2D {
  const shore = new Path2D();
  const beyond = around + BEYOND;
  const seen = geoIdentity()
    .scale(zoom)
    .translate([x, y])
    .clipExtent([
      [-beyond, -beyond],
      [width + beyond, height + beyond],
    ]);
  const draw = geoPath(
    seen,
    collector((ring) => {
      const [[left, top], [right, bottom]] = boundsOf(ring);
      if (right - left < leastIsland && bottom - top < leastIsland) return;
      let [lastX, lastY] = ring[0]!;
      shore.moveTo(lastX, lastY);
      for (const [atX, atY] of ring) {
        if (Math.abs(atX - lastX) + Math.abs(atY - lastY) < leastStep) continue;
        shore.lineTo(atX, atY);
        [lastX, lastY] = [atX, atY];
      }
      shore.closePath();
    }),
  );
  draw({ type: 'Polygon', coordinates: rings });
  return shore;
}

function boundsOf(ring: Rings[number]): [[number, number], [number, number]] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return [
    [left, top],
    [right, bottom],
  ];
}

/** The coast around some places, and where they are on it. */
export function drawMap(
  places: readonly Pick<Place, 'lat' | 'lon'>[],
  room = MAP_WIDTH,
): MapDrawing {
  const width = Math.max(LEAST_WIDTH, Math.min(MAP_WIDTH, room));
  const shown = around(places, LEAST_DEGREES);
  shown.projection.fitWidth(width - 2 * EDGE, shown.corners);
  const [[, top], [, bottom]] = geoPath(shown.projection).bounds(shown.corners);
  const height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, bottom - top + 2 * EDGE)));
  const { rings, points } = drawn(places, shown, {
    width,
    height,
    edge: EDGE,
    leastLand: LEAST_LAND,
  });
  const line = (ring: Rings[number]) =>
    ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');
  return { width, height, points, coast: rings.map((ring) => `M${line(ring)}Z`).join('') };
}

/** The same places in a frame of any size, to come closer to: up to `most` times as large. */
export function drawLargeMap(
  places: readonly Pick<Place, 'lat' | 'lon'>[],
  { width, height }: { width: number; height: number },
): Drawn & { most: number } {
  const shown = around(places, LARGE_LEAST_DEGREES);
  const edge = Math.min(LARGE_EDGE, width / 5, height / 5);
  const drawing = drawn(places, shown, { width, height, edge });
  return {
    ...drawing,
    most: Math.max(LEAST_ZOOM, CLOSEST / (shown.projection.scale() * RADIANS)),
  };
}
