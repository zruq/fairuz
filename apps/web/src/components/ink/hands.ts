/** A hand comes down with its pen, or right after it. */
const PEN_NEAR_MS = 500;

interface At {
  x: number;
  y: number;
}

/**
 * What touches the pages of a reader. A pen writes, and the hand that holds it rests on the screen,
 * which must do nothing at all. Fingers scroll, and draw as long as nobody has used a pen. There is
 * one for all pages, since a hand lies across several and two fingers can be on two of them.
 */
export class Hands {
  readonly #fingers = new Map<number, At>();
  /** Those of a resting hand, until they are lifted. */
  readonly #resting = new Set<number>();
  #pen: number | null = null;
  #penSeenAt = -Infinity;
  /** Gives up what a finger is drawing, on whichever page. */
  giveUp: (() => void) | null = null;

  /** The pen is on the paper, or over it. */
  penSeen(): void {
    this.#penSeenAt = performance.now();
  }

  /** What was taken for a finger until now was the hand. */
  penDown(id: number): void {
    this.#pen = id;
    this.giveUp?.();
    for (const finger of this.#fingers.keys()) this.#resting.add(finger);
    this.#fingers.clear();
  }

  fingerDown(id: number, at: At, hasPen: boolean): 'draws' | 'scrolls' | 'rests' {
    if (this.#isWriting) {
      this.#resting.add(id);
      return 'rests';
    }
    this.#fingers.set(id, at);
    if (!hasPen && this.#fingers.size === 1) return 'draws';
    this.giveUp?.();
    return 'scrolls';
  }

  /** How far the page is to move with a finger. Null for one that draws or rests. */
  fingerMoved(id: number, at: At, hasPen: boolean): At | null {
    const before = this.#fingers.get(id);
    if (!before) return null;
    this.#fingers.set(id, at);
    const count = this.#fingers.size;
    if (!hasPen && count === 1) return null;
    return { x: (before.x - at.x) / count, y: (before.y - at.y) / count };
  }

  lifted(id: number): void {
    this.#fingers.delete(id);
    this.#resting.delete(id);
    if (this.#pen !== id) return;
    this.#pen = null;
    this.penSeen();
  }

  /** A hand rests on the screen, or is about to: its touches are not for zooming either. */
  get isResting(): boolean {
    return this.#isWriting || this.#resting.size > 0;
  }

  get #isWriting(): boolean {
    return this.#pen !== null || performance.now() - this.#penSeenAt < PEN_NEAR_MS;
  }

  clear(): void {
    this.#fingers.clear();
    this.#resting.clear();
    this.#pen = null;
    this.giveUp = null;
  }
}
