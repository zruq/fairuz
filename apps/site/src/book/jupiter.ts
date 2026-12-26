/**
 * Where the Earth and Jupiter were between two years, seen from above, with the Sun in the middle
 * and the distance of the Earth from it as one. From the mean elements of their orbits (E. M.
 * Standish, “Approximate Positions of the Planets”, JPL), leaving out how little these are tilted.
 */
export interface Point {
  x: number;
  y: number;
}
interface Orbit {
  /** Half of its long axis, and how far it is from a circle. */
  size: number;
  flatness: number;
  /** In 2000 and how much more in a century, in degrees: the planet, and where it is nearest. */
  planet: [at: number, more: number];
  nearest: [at: number, more: number];
}

const EARTH: Orbit = {
  size: 1.00000018,
  flatness: 0.01673163,
  planet: [100.46691572, 35999.37306329],
  nearest: [102.93005885, 0.3179526],
};
const JUPITER: Orbit = {
  size: 5.20248019,
  flatness: 0.0485359,
  planet: [34.33479152, 3034.90371757],
  nearest: [14.27495244, 0.18199196],
};

const RADIANS = Math.PI / 180;

function placeOf({ size, flatness, planet, nearest }: Orbit, year: number): Point {
  const centuries = (year - 2000) / 100;
  const at = ([then, more]: [number, number]) => (then + more * centuries) * RADIANS;
  const mean = at(planet) - at(nearest);
  let angle = mean;
  for (let i = 0; i < 5; i++) angle = mean + flatness * Math.sin(angle);
  const [x, y] = [
    size * (Math.cos(angle) - flatness),
    size * Math.sqrt(1 - flatness ** 2) * Math.sin(angle),
  ];
  const [cos, sin] = [Math.cos(at(nearest)), Math.sin(at(nearest))];
  // On a screen, y goes down.
  return { x: x * cos - y * sin, y: -(x * sin + y * cos) };
}

export const earthIn = (year: number) => placeOf(EARTH, year);
export const jupiterIn = (year: number) => placeOf(JUPITER, year);

/** The years of the figure in the book. */
export const FROM = 1708;
export const TO = 1720;

const STEPS = 480;
const steps = Array.from({ length: STEPS + 1 }, (_, i) => {
  const year = FROM + (i / STEPS) * (TO - FROM);
  return { year, earth: earthIn(year), jupiter: jupiterIn(year) };
});
const lineOf = (points: Point[]) =>
  points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('');

/** Once around the Sun. */
export const EARTH_ORBIT = `${lineOf(
  Array.from({ length: 72 }, (_, i) => earthIn(FROM + i / 72)),
)}Z`;

/**
 * Where somebody sees a thing who stands on the Earth, at 1, on the Sun, at 0, or in between. What
 * they stand on does not move for them.
 */
export const seenFrom = (standing: number, { x, y }: Point, earth: Point): Point => ({
  x: x - standing * earth.x,
  y: y - standing * earth.y,
});

/** What Jupiter has drawn until then, as they see it. */
export function pathOf(standing: number, until: number): string {
  const past = steps.filter(({ year }) => year < until);
  const now = { earth: earthIn(until), jupiter: jupiterIn(until) };
  return lineOf([...past, now].map(({ jupiter, earth }) => seenFrom(standing, jupiter, earth)));
}
