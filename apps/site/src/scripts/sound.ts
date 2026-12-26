import type { SoundName } from './player.ts';

interface How {
  /** In so many seconds. */
  after?: number;
  /** What it comes from. A scene can still catch up when somebody has jumped away from it. */
  from?: Element;
}
type Hear = (name: SoundName, how?: How) => void;
let play: Hear | null = null;
let place: () => number | null = () => null;

/** `player.ts` says how a sound is made, once somebody has switched them on. */
export function setPlayer(made: Hear, beat: typeof place): void {
  play = made;
  place = beat;
}

/** Makes a small sound for those who have the sound on, if what it comes from is on the screen. */
export const hear: Hear = (name, how) => play?.(name, how);

/**
 * At which beat the music is, and how far on the way to the next, for the logo in the foot. Null
 * unless the music was switched on there: whoever switched it on at the top finds the logo asleep.
 */
export const beat = () => place();
