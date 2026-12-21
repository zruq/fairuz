import { z } from 'zod';
import { NormalizedBBoxSchema } from './primitives.ts';
import { compareStarts, startOfPlace, TextPlaceSchema } from './reading-text.ts';

/**
 * Where exactly something is in a file. Everything in Fairuz counts in pages; only this is told
 * apart by what the file is: the pages of a PDF never change, and a text is laid out anew for every
 * window.
 */

/** On a page of a PDF. */
export const PageSpotSchema = z.object({
  in: z.literal('page'),
  /** Around all of it. */
  bbox: NormalizedBBoxSchema,
  /** One per line of text; empty for an area. */
  boxes: z.array(NormalizedBBoxSchema).max(5000).default([]),
});
export type PageSpot = z.infer<typeof PageSpotSchema>;

/** In a file with a text of its own, by its letters. */
export const TextSpotSchema = TextPlaceSchema.extend({ in: z.literal('text') });
export type TextSpot = z.infer<typeof TextSpotSchema>;

export const SpotSchema = z.discriminatedUnion('in', [PageSpotSchema, TextSpotSchema]);
export type Spot = z.infer<typeof SpotSchema>;

/** A spot, and the page it is on or begins on. */
export const PlacedSchema = z.object({ pageNum: z.number().int().positive(), spot: SpotSchema });
export type Placed = z.infer<typeof PlacedSchema>;

/** The order things have in a file. */
export function comparePlaced(a: Placed, b: Placed): number {
  if (a.pageNum !== b.pageNum) return a.pageNum - b.pageNum;
  if (a.spot.in === 'page' && b.spot.in === 'page') return a.spot.bbox.y - b.spot.bbox.y;
  if (a.spot.in === 'text' && b.spot.in === 'text') {
    return compareStarts(startOfPlace(a.spot), startOfPlace(b.spot)) || a.spot.end - b.spot.end;
  }
  return 0;
}
