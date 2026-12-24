/**
 * What is shown before it is saved. However many choices for one thing are on their way, and
 * whichever of them fail, also all at once when the connection goes: the last one to come back says
 * what the server has.
 */
export class ShownEarly<T> {
  readonly #open = new Map<string, { saved: T; pending: number; hasFailed: boolean }>();

  /** A choice goes out. `saved` is what is there now, if it is the only one. */
  start(key: string, saved: T): void {
    const open = this.#open.get(key) ?? { saved, pending: 0, hasFailed: false };
    open.pending += 1;
    this.#open.set(key, open);
  }

  /** The server has this now. */
  keep(key: string, saved: T): void {
    const open = this.#open.get(key);
    if (open) open.saved = saved;
  }

  /** A choice came back. Null while there are others: what they chose is on screen. */
  end(key: string, isSaved: boolean): { saved: T; hasFailed: boolean } | null {
    const open = this.#open.get(key);
    if (!open) return null;
    open.pending -= 1;
    open.hasFailed ||= !isSaved;
    if (open.pending > 0) return null;
    this.#open.delete(key);
    return open;
  }
}
