/** Times are in ms from the start of a reaction. */

const EASES = {
  linear: (t: number) => t,
  in: (t: number) => t * t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  /** Past the end and back. */
  back: (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  spring: (t: number) =>
    t === 0 || t === 1 ? t : 2 ** (-9 * t) * Math.sin((t * 9 - 0.75) * ((2 * Math.PI) / 3)) + 1,
};
/** A value at a time in ms, and how it gets there from the one before. */
type Key = [at: number, value: number, ease?: keyof typeof EASES];

export function follow(t: number, keys: readonly Key[]): number {
  const next = keys.findIndex(([at]) => t < at);
  if (next === 0) return keys[0]![1];
  if (next === -1) return keys.at(-1)![1];
  const [from, a] = keys[next - 1]!;
  const [to, b, ease = 'inOut'] = keys[next]!;
  return a + (b - a) * EASES[ease]((t - from) / (to - from));
}

/** One jump after another: 0 on the ground, 1 at the top. */
export const hops = (t: number, from: number, to: number, each: number) => {
  if (t <= from || t >= to) return 0;
  const at = ((t - from) % each) / each;
  return 4 * at * (1 - at);
};
/** 1 whenever a jump ends on the ground, also the last one, and gone soon after. */
export const landing = (t: number, from: number, to: number, each: number) => {
  if (t < from + each / 2 || t > to + each / 7) return 0;
  const at = ((t - from) % each) / each;
  return Math.max(0, 1 - Math.min(at, 1 - at) * 7);
};
export const sway = (t: number, from: number, to: number, each: number, by: number) =>
  t <= from || t >= to
    ? 0
    : Math.sin(((t - from) / each) * 2 * Math.PI) *
      by *
      Math.min(1, (t - from) / 150, (to - t) / 150);
