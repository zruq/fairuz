import type { Reaction } from '@fairuz/contracts';
import type { Cut } from '../mark-cuts.ts';
import {
  ARCS,
  bend,
  BOLD,
  lay,
  type Laid,
  moved,
  type Nuqta,
  nuqtaOutline,
  type Point,
  toPath,
} from './pen.ts';
import { BURST, ACTS, type Pose } from './poses.ts';

/** Where the nuqta is at rest, and half its side. */
const HOME: Record<Cut, Nuqta> = {
  display: { x: 11.8, y: 17.08, half: 3.3, turn: 32 },
  text: { x: 11.8, y: 17.15, half: 3.7, turn: 32 },
};

export interface Frame {
  arc: string;
  nuqta: string;
  /** The nuqta is behind the arc. */
  isBehind: boolean;
  bits: { path: string; tone: 'nuqta' | 'light' | 'ink'; opacity: number; isBehind: boolean }[];
}

/** The most small pieces there are at once. */
export const MAX_BITS = BURST.length;

const REST: Pose = {};

/** The mark at one moment of a reaction. At rest without one: the logo. */
export function frameOf(reaction: Reaction | null, t: number, cut: Cut, isRtl = false): Frame {
  const pose = reaction ? ACTS[reaction].pose(t, isRtl) : REST;
  const { to, by = 0, ...arcMove } = pose.arc ?? {};
  const { rest, ...shapes } = ARCS[cut];
  const home = HOME[cut];
  const shape = typeof to === 'function' ? to(BOLD[cut]) : to ? shapes[to] : rest;
  const laid = lay(bend(rest, shape, by));
  const arc: Laid = { spine: moved(laid.spine, arcMove), outline: moved(laid.outline, arcMove) };
  const { x = 0, y = 0, size = 1, behind = false, ...how } = pose.nuqta ?? {};
  const nuqta: Nuqta = {
    turn: home.turn,
    ...how,
    x: home.x + x,
    y: home.y + y,
    half: home.half * Math.max(0, size),
  };
  const draw = (points: readonly Point[]) => toPath(moved(points, pose.whole));
  return {
    arc: draw(arc.outline),
    nuqta: draw(nuqtaOutline(nuqta)),
    isBehind: behind,
    bits: (pose.bits?.(arc, nuqta) ?? [])
      .filter(({ half, opacity = 1 }) => half > 0.02 && opacity > 0)
      .map((bit) => ({
        path: draw(nuqtaOutline(bit)),
        tone: bit.tone ?? 'nuqta',
        opacity: bit.opacity ?? 1,
        isBehind: bit.behind ?? false,
      })),
  };
}
