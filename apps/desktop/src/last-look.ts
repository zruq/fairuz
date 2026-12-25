import type { WebContents } from 'electron';

/** What a window showed: four bytes for each pixel, blue first. */
export interface Look {
  width: number;
  height: number;
  pixels: Uint8Array;
}

/**
 * How the window looked before it was loaded again. The page that comes shows this until it is
 * there itself: what is in between is an empty window, and then parts of one.
 */
export class LastLook {
  #look: Look | null = null;
  /** Counts what was asked for, so that a picture that comes too late is not kept. */
  #latest = 0;

  async keep(page: Pick<WebContents, 'capturePage'>): Promise<void> {
    this.take();
    const asked = this.#latest;
    const image = await page.capturePage();
    if (asked !== this.#latest || image.isEmpty()) return;
    this.#look = { ...image.getSize(), pixels: image.toBitmap() };
  }

  /** Every page takes it, also one that does not show it, so it is never there for a later one. */
  take(): Look | null {
    const look = this.#look;
    this.#look = null;
    this.#latest += 1;
    return look;
  }
}
