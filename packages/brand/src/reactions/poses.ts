import type { Reaction } from '@fairuz/contracts';
import { type ArcShape, type Laid, type Move, type Ribbon, type Nuqta, wave } from './pen.ts';
import { follow, hops, landing, sway } from './timing.ts';

/**
 * What the arc and the nuqta do in each reaction. They become the reaction themselves; nothing
 * is put beside the mark but small pieces of the nuqta. Every one starts and ends as the logo.
 */

/** A small piece of the nuqta. */
export interface Bit extends Nuqta {
  tone?: 'light' | 'ink';
  opacity?: number;
  /** Behind the arc instead of in front of it. */
  behind?: boolean;
}

export interface Pose {
  /** What the arc turns into, and how far it is. */
  arc?: Move & { to?: ArcShape | ((bold: number) => Ribbon); by?: number };
  /** From where it rests; `size` is of its own. */
  nuqta?: Partial<Omit<Nuqta, 'half'>> & { size?: number; behind?: boolean };
  /** Both together. */
  whole?: Move;
  bits?: (arc: Laid, nuqta: Nuqta) => Bit[];
}

export interface Act {
  /** How long it takes, and when it says most, for a still. */
  ms: number;
  peak: number;
  pose: (t: number, isRtl: boolean) => Pose;
}

const HEARTS = [
  { at: 300, x: 10.4, half: 1.6, drift: -2.2 },
  { at: 600, x: 14.6, half: 1.35, drift: 2.6 },
  { at: 900, x: 8, half: 1.15, drift: -3.6 },
  { at: 1200, x: 12.6, half: 1.75, drift: 0.6 },
  { at: 1420, x: 16.4, half: 1.1, drift: 3 },
];

/** Of the music it nods to, in ms. */
const BEAT = 460;
/** When it nods to it in “humming”, with headphones on: from when, how long each, and how often. */
export const NODS = { from: 700, each: BEAT, count: 4 };

export const BURST = Array.from({ length: 13 }, (_, i) => {
  const angle = -Math.PI / 2 + (i - 6) * 0.42;
  const far = [15, 9.5, 12.5][i % 3]!;
  return {
    x: Math.cos(angle) * far,
    y: Math.sin(angle) * far * 0.8,
    half: [1.25, 0.9, 1.05, 0.75][i % 4]!,
    spin: (i % 2 ? 1 : -1) * (150 + 50 * (i % 3)),
    tone: (['light', undefined, 'ink', undefined] as const)[i % 4],
  };
});

export const ACTS: Record<Reaction, Act> = {
  hello: {
    ms: 1700,
    peak: 640,
    // The arc is its hat.
    pose: (t) => ({
      arc: {
        around: { x: 20, y: 13 },
        x: follow(t, [
          [140, 0],
          [430, 0.5, 'back'],
          [1000, 0.5],
          [1260, 0, 'in'],
        ]),
        y: follow(t, [
          [0, 0],
          [140, 0.9, 'out'],
          [430, -0.7, 'back'],
          [1000, -0.7],
          [1260, 0.5, 'in'],
          [1500, 0, 'spring'],
        ]),
        turn: follow(t, [
          [140, 0],
          [430, 15, 'back'],
          [660, 11],
          [860, 16],
          [1000, 15],
          [1260, 0, 'in'],
        ]),
      },
      nuqta: {
        y: follow(t, [
          [0, 0],
          [140, 0.5],
          [430, -0.7, 'back'],
          [660, 0.9],
          [860, -0.7],
          [1260, 0],
          [1330, 0.5, 'out'],
          [1560, 0],
        ]),
        h: follow(t, [
          [0, 1],
          [140, 0.82],
          [430, 1.08, 'back'],
          [660, 0.84],
          [860, 1.06],
          [1260, 1],
          [1330, 0.8, 'out'],
          [1600, 1, 'spring'],
        ]),
        size: follow(t, [
          [140, 1],
          [430, 1.1, 'back'],
          [1100, 1.1],
          [1300, 1],
        ]),
      },
    }),
  },
  love: {
    ms: 3000,
    peak: 1180,
    // They rise from behind the arc while the nuqta hops.
    pose: (t) => {
      const [from, to, each] = [260, 1460, 300];
      const hop = hops(t, from, to, each);
      const hit = landing(t, from, to, each);
      return {
        arc: { y: hop * -0.7, turn: sway(t, from, to, each * 2, 4) },
        nuqta: {
          y: -hop * 1.6,
          w: 1 + hit * 0.12,
          h: 1 - hit * 0.2,
          turn: 32 + sway(t, from, to, each * 2, 9),
          size: follow(t, [
            [0, 1],
            [from, 0.94],
            [to, 1],
            [1700, 1.06, 'out'],
            [2300, 1],
          ]),
        },
        bits: () =>
          HEARTS.flatMap(({ at, x, half, drift }): Bit[] => {
            const s = (t - at) / 1500;
            if (s <= 0 || s >= 1) return [];
            const rise = 1 - (1 - s) ** 2;
            return [
              {
                x: x + drift * rise + Math.sin(s * 7 + x) * 0.5,
                y: 5.6 - rise * 10.5,
                half:
                  half *
                  follow(s, [
                    [0, 0.5],
                    [0.25, 1, 'back'],
                  ]),
                turn: 45 + Math.sin(s * 7 + x) * 12,
                shape: 'heart',
                by: 1,
                behind: true,
                opacity: follow(s, [
                  [0.65, 1],
                  [1, 0],
                ]),
              },
            ];
          }),
      };
    },
  },
  laugh: {
    ms: 2900,
    peak: 780,
    // Upside down the arc is a grin. The nuqta splits into two eyes, squeezed shut.
    pose: (t) => {
      const [from, to, each] = [600, 2000, 200];
      const up =
        hops(t, from, to, each) *
        follow(t, [
          [from, 1],
          [1400, 1],
          [to, 0.4],
        ]);
      const apart = follow(t, [
        [160, 0],
        [540, 1, 'back'],
        [2080, 1],
        [2440, 0],
      ]);
      const eye = {
        y:
          follow(t, [
            [160, 0],
            [540, 0.9],
            [2080, 0.9],
            [2440, 0],
          ]) +
          up * 0.7,
        // Against the turn of the whole, so that both stay upright.
        turn:
          32 -
          follow(t, [
            [150, 0],
            [540, 167],
            [2080, 167],
            [2460, 0],
          ]),
        shape: 'fold' as const,
        by: follow(t, [
          [380, 0],
          [560, 1, 'out'],
          [2060, 1],
          [2260, 0],
        ]),
        size: 1 - apart * 0.56,
      };
      return {
        whole: {
          around: { x: 12, y: 12.6 },
          turn:
            follow(t, [
              [0, 0],
              [150, -14, 'out'],
              [540, 180, 'back'],
              [2040, 180],
              [2180, 170, 'out'],
              [2600, 360, 'back'],
            ]) + sway(t, from, to, each * 2, 6),
          y: -up * 1.5,
        },
        nuqta: { ...eye, x: apart * 4.9 },
        bits: (_, nuqta) => (apart > 0.02 ? [{ ...nuqta, x: nuqta.x - apart * 9.4 }] : []),
      };
    },
  },
  nervous: {
    ms: 3200,
    peak: 1150,
    // The arc becomes a mouth that won't hold still, and two eyes dart about.
    pose: (t) => {
      const apart = follow(t, [
        [140, 0],
        [540, 1, 'back'],
        [2400, 1],
        [2760, 0],
      ]);
      const dart = follow(t, [
        [700, 0],
        [760, 1.3, 'out'],
        [1120, 1.3],
        [1180, -1.5, 'out'],
        [1560, -1.5],
        [1620, 1.3, 'out'],
        [1880, 1.3],
        [1960, 0, 'out'],
      ]);
      return {
        arc: {
          to: wave({
            phase: Math.sin(t / 95) * 0.07 + t / 5200,
            y: 18.2,
            from: 3.6,
            to: 20.4,
            length: 7.8,
            height: 1.2,
            widths: [0.8, 1.05, 1.15, 1.05, 0.8],
          }),
          by: follow(t, [
            [100, 0],
            [560, 1, 'inOut'],
            [2360, 1],
            [2860, 0, 'back'],
          ]),
          x: sway(t, 560, 2360, 95, 0.12),
        },
        nuqta: {
          x: apart * 4.7 + dart * 0.9,
          y:
            follow(t, [
              [100, 0],
              [540, -8.6, 'back'],
              [2400, -8.6],
              [2820, 0],
            ]) +
            Math.abs(dart) * 0.15,
          size: 1 - Math.min(1, apart) * 0.36,
          turn: 32 - Math.min(1, apart) * 32,
          h: follow(t, [
            [1880, 1],
            [1960, 0.12, 'out'],
            [2080, 1.1, 'out'],
            [2300, 1],
          ]),
        },
        bits: (_, nuqta) => (apart > 0.02 ? [{ ...nuqta, x: nuqta.x - apart * 9 }] : []),
      };
    },
  },
  surprised: {
    ms: 2000,
    peak: 640,
    pose: (t) => ({
      whole: {
        y: follow(t, [
          [140, 0],
          [330, -2.6, 'out'],
          [500, 0.2, 'in'],
          [560, 0],
        ]),
        turn: sway(t, 500, 1000, 170, 4),
        around: { x: 12, y: 22 },
      },
      arc: {
        to: 'bang',
        by: follow(t, [
          [120, 0],
          [380, 1, 'back'],
          [1420, 1],
          [1700, 0, 'back'],
        ]),
        y: follow(t, [
          [0, 0],
          [130, 1.6, 'out'],
          [330, 0, 'back'],
        ]),
      },
      nuqta: {
        x: follow(t, [
          [130, 0],
          [360, 0.1],
          [1420, 0.1],
          [1660, 0],
        ]),
        y: follow(t, [
          [0, 0],
          [130, 0.7, 'out'],
          [360, 3.1, 'back'],
          [1420, 3.1],
          [1680, 0, 'back'],
        ]),
        h: follow(t, [
          [0, 1],
          [130, 0.6, 'out'],
          [360, 1, 'back'],
        ]),
        size: follow(t, [
          [130, 1],
          [360, 0.76, 'back'],
          [1420, 0.76],
          [1680, 1, 'back'],
        ]),
      },
    }),
  },
  puzzled: {
    ms: 2500,
    peak: 700,
    pose: (t, isRtl) => ({
      whole: {
        // The question mark of Arabic opens the other way.
        turn:
          (isRtl ? -1 : 1) *
          follow(t, [
            [200, 0],
            [620, 11, 'back'],
            [1080, 11],
            [1420, -9, 'back'],
            [1800, -9],
            [2050, 0],
          ]),
        around: { x: 12, y: 21 },
      },
      arc: {
        to: isRtl ? 'hookArabic' : 'hook',
        by: follow(t, [
          [80, 0],
          [520, 1, 'back'],
          [1900, 1],
          [2280, 0, 'back'],
        ]),
      },
      nuqta: {
        x:
          (isRtl ? 3 : 1) *
          follow(t, [
            [80, 0],
            [480, 0.1],
            [1900, 0.1],
            [2240, 0],
          ]),
        y: follow(t, [
          [80, 0],
          [480, 3.4, 'back'],
          [1080, 3.4],
          [1220, 2.2, 'out'],
          [1360, 3.4, 'in'],
          [1900, 3.4],
          [2240, 0, 'back'],
        ]),
        size: follow(t, [
          [80, 1],
          [480, 0.72, 'back'],
          [1900, 0.72],
          [2240, 1, 'back'],
        ]),
        // Mirrored as well, so that it stands on its tip under both.
        turn: isRtl
          ? follow(t, [
              [80, 32],
              [480, 58],
              [1080, 58],
              [1360, -32],
              [1900, -32],
              [2240, -58],
            ])
          : follow(t, [
              [1080, 32],
              [1360, 122],
            ]),
      },
    }),
  },
  celebrate: {
    ms: 2700,
    peak: 880,
    // The nuqta leaps out over the arc and bursts, then drops back in.
    pose: (t) => ({
      arc: {
        y: follow(t, [
          [0, 0],
          [200, 1, 'out'],
          [330, -1.2, 'out'],
          [620, 0],
          [1720, 0],
          [1800, 0.9, 'out'],
          [2200, 0, 'spring'],
        ]),
      },
      nuqta: {
        y: follow(t, [
          [0, 0],
          [200, 1.5, 'out'],
          [600, -14.6, 'out'],
          [1340, -23, 'linear'],
          [1760, 0.6, 'in'],
          [2050, 0],
        ]),
        w: follow(t, [
          [0, 1],
          [200, 1.22, 'out'],
          [300, 0.85],
          [560, 1],
          [1740, 1],
          [1800, 1.3, 'out'],
          [2250, 1, 'spring'],
        ]),
        h: follow(t, [
          [0, 1],
          [200, 0.62, 'out'],
          [300, 1.2],
          [560, 1],
          [1740, 1.1],
          [1800, 0.62, 'out'],
          [2250, 1, 'spring'],
        ]),
        turn: follow(t, [
          [200, 32],
          [620, 302, 'linear'],
          [1340, 32, 'linear'],
          [1780, 212, 'linear'],
        ]),
        size: follow(t, [
          [540, 1],
          [640, 1.25, 'out'],
          [680, 0],
          [1340, 0],
          [1345, 1],
        ]),
      },
      bits: () => {
        if (t < 620 || t > 1900) return [];
        const s = (t - 620) / 1000;
        return BURST.map(({ x, y, half, spin, tone }) => ({
          x: 11.8 + x * (1 - Math.exp(-4 * s)),
          y: 2.4 + y * (1 - Math.exp(-4 * s)) + 15 * s * s,
          half: half * Math.min(1, s * 14),
          turn: 32 + spin * s,
          h: 0.45 + 0.55 * Math.abs(Math.cos(s * 5 + x)),
          tone,
          opacity: follow(t, [
            [1350, 1],
            [1880, 0],
          ]),
        }));
      },
    }),
  },
  hug: {
    ms: 3000,
    peak: 1000,
    pose: (t) => {
      const squeeze = follow(t, [
        [640, 0],
        [900, 1],
        [1250, 0.3],
        [1600, 1],
        [2050, 0.2],
        [2300, 0],
      ]);
      return {
        whole: { turn: sway(t, 640, 2300, 1660, 6), around: { x: 12, y: 21 } },
        arc: {
          to: 'arms',
          by: follow(t, [
            [0, 0],
            [160, -0.12, 'out'],
            [660, 1],
            [2250, 1],
            [2680, 0, 'back'],
          ]),
          scale: 1 - squeeze * 0.05,
          around: { x: 12, y: 11.5 },
        },
        nuqta: {
          behind: t > 300 && t < 2400,
          x: follow(t, [
            [160, 0],
            [620, 0.2],
            [2250, 0.2],
            [2620, 0],
          ]),
          y: follow(t, [
            [160, 0],
            [620, -4.2],
            [2250, -4.2],
            [2620, 0, 'back'],
          ]),
          size: follow(t, [
            [160, 1],
            [620, 0.95],
            [2250, 0.95],
            [2620, 1],
          ]),
          h: 1 - squeeze * 0.1,
          shape: 'round',
          by: squeeze * 0.35,
        },
      };
    },
  },
  sleepy: {
    ms: 3600,
    peak: 1500,
    // The arc is a heavy lid. It nods off, and catches itself.
    pose: (t) => ({
      whole: {
        turn: follow(t, [
          [300, 0],
          [1500, 5],
          [2150, 13, 'in'],
          [2300, -3, 'out'],
          [2600, 0],
        ]),
        y: follow(t, [
          [2150, 0],
          [2280, -1.6, 'out'],
          [2460, 0, 'in'],
        ]),
        around: { x: 12, y: 22 },
      },
      arc: {
        y: follow(t, [
          [0, 0],
          [800, 3.6],
          [1100, 3],
          [1900, 4.6],
          [2150, 4.6],
          [2290, -1.2, 'out'],
          [2800, 0],
        ]),
      },
      nuqta: {
        y: follow(t, [
          [0, 0],
          [800, 1.6],
          [1900, 2.1],
          [2150, 2.1],
          [2290, 0, 'out'],
        ]),
        h: follow(t, [
          [0, 1],
          [800, 0.42],
          [1100, 0.56],
          [1900, 0.13],
          [2150, 0.13],
          [2290, 1.16, 'out'],
          [2620, 1.1],
          [2690, 0.1],
          [2780, 1],
          [2900, 1],
          [2960, 0.1],
          [3060, 1],
        ]),
        w: follow(t, [
          [0, 1],
          [800, 1.08],
          [2150, 1.08],
          [2620, 1],
        ]),
        turn: follow(t, [
          [0, 32],
          [800, 45],
          [2300, 45],
          [2620, 32],
        ]),
      },
    }),
  },
  humming: {
    ms: 3400,
    peak: 1080,
    // The arc sits on the nuqta's head, and the nuqta nods along.
    pose: (t) => {
      const { from } = NODS;
      const to = from + BEAT * NODS.count;
      const up = hops(t, from, to, BEAT);
      const hit = landing(t, from, to, BEAT);
      const cups = follow(t, [
        [420, 0],
        [600, 1, 'back'],
        [to + 60, 1],
        [to + 240, 0],
      ]);
      return {
        whole: {
          turn: sway(t, from, to, BEAT * 2, 8),
          y: -up * 1.1,
          around: { x: 12, y: 22 },
        },
        arc: {
          to: 'headphones',
          by: follow(t, [
            [80, 0],
            [460, 1, 'back'],
            [to + 120, 1],
            [to + 480, 0, 'back'],
          ]),
          y:
            follow(t, [
              [80, 0],
              [300, -2.4, 'out'],
              [520, 0, 'in'],
              [600, 0.4, 'out'],
              [760, 0],
            ]) +
            hit * 0.4,
        },
        nuqta: {
          turn: follow(t, [
            [80, 32],
            [460, 45],
            [to + 120, 45],
            [to + 440, 32],
          ]),
          y:
            follow(t, [
              [80, 0],
              [460, -0.6],
              [to + 120, -0.6],
              [to + 440, 0],
            ]) +
            hit * 0.3,
          w: 1 + hit * 0.05,
          h: 1 - hit * 0.13,
          size: follow(t, [
            [80, 1],
            [460, 1.04],
            [to + 120, 1.04],
            [to + 440, 1],
          ]),
        },
        bits: ({ spine }) =>
          [spine[0]!, spine.at(-1)!].map((end, i) => ({
            x: end.x + (i ? -0.3 : 0.3),
            y: end.y + 0.9,
            half: 2.3 * cups,
            turn: 0,
            w: 0.62,
            h: 1.15,
            tone: 'ink',
          })),
      };
    },
  },
  aha: {
    ms: 2400,
    peak: 800,
    pose: (t) => ({
      whole: {
        y: follow(t, [
          [420, 0],
          [560, -1.1, 'out'],
          [740, 0, 'in'],
        ]),
      },
      arc: {
        to: 'bulb',
        by: follow(t, [
          [80, 0],
          [440, 1, 'back'],
          [1780, 1],
          [2140, 0, 'back'],
        ]),
      },
      nuqta: {
        x: follow(t, [
          [80, 0],
          [420, 0.2],
          [1780, 0.2],
          [2100, 0],
        ]),
        y: follow(t, [
          [80, 0],
          [420, 4.1, 'back'],
          [1780, 4.1],
          [2100, 0, 'back'],
        ]),
        turn: follow(t, [
          [80, 32],
          [420, 0, 'back'],
          [1780, 0],
          [2100, 32],
        ]),
        w: follow(t, [
          [80, 1],
          [420, 0.95],
          [1780, 0.95],
          [2100, 1],
        ]),
        h: follow(t, [
          [80, 1],
          [420, 0.52],
          [1780, 0.52],
          [2100, 1],
        ]),
        size: follow(t, [
          [80, 1],
          [420, 0.9],
          [1780, 0.9],
          [2100, 1],
        ]),
      },
      bits: () =>
        [-68, -34, 0, 34, 68].map((angle, i) => {
          const begin = 520 + Math.abs(i - 2) * 45;
          const far = follow(t, [
            [begin, 8.5],
            [begin + 260, 11.6, 'out'],
          ]);
          return {
            x: 12 + Math.sin((angle * Math.PI) / 180) * far,
            y: 8.6 - Math.cos((angle * Math.PI) / 180) * far,
            half: follow(t, [
              [begin, 0],
              [begin + 220, 0.95, 'back'],
              [1450, 0.95],
              [1700, 0],
            ]),
            turn: angle + 45,
          };
        }),
    }),
  },
  wink: {
    ms: 1700,
    peak: 480,
    pose: (t) => ({
      whole: {
        turn: follow(t, [
          [60, 0],
          [320, 12, 'back'],
          [960, 12],
          [1300, 0, 'back'],
        ]),
        around: { x: 12, y: 22 },
      },
      arc: {
        y: follow(t, [
          [0, 0],
          [240, 1, 'out'],
          [760, 1],
          [960, -0.9, 'out'],
          [1350, 0],
        ]),
      },
      nuqta: {
        shape: 'fold',
        by: follow(t, [
          [60, 0],
          [260, 1, 'out'],
          [760, 1],
          [940, 0],
        ]),
        // Upright against the lean of the whole.
        turn: 34,
        y: follow(t, [
          [60, 0],
          [260, 0.5],
          [760, 0.5],
          [960, 0],
        ]),
        size: follow(t, [
          [60, 1],
          [260, 0.95],
          [760, 0.95],
          [960, 1.12, 'out'],
          [1350, 1],
        ]),
      },
    }),
  },
};
