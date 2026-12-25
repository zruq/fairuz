import { citedPassage, type PluginItemSign, type Spot } from '@fairuz/contracts';
import type { Passage, PlaceOnPage } from 'fairuz';
import type { ExactPlace } from 'fairuz/next';
import type { ShownSource } from '../../state/reader-focus.ts';

type SavedPlace = NonNullable<PluginItemSign['at']>;
type ExactlyThere = Extract<SavedPlace, { spot: unknown }>;

const MOST_WORDS = 2_000;

/** Where the passages are that plugins were given, by the object each of them got. */
const exact = new WeakMap<Passage, ExactlyThere>();

/** The same passage, with its place known: a word can stand on a page many times. */
export function passageAt(passage: Passage, spot: Spot | undefined): Passage {
  if (spot) exact.set(passage, { spot, words: passage.text.slice(0, MOST_WORDS) });
  return passage;
}

export const placeOf = (passage: Passage): ExactPlace | string =>
  exact.get(passage) ?? passage.text;

/** What to look for on a page for a place that a plugin names. Null when it names nothing. */
export function shownAt(place: PlaceOnPage | ExactPlace): SavedPlace | null {
  if (typeof place === 'string') return citedPassage(place);
  // It is checked where it is saved.
  if ('spot' in place) return place as ExactlyThere;
  return 'picture' in place ? place : { bbox: place };
}

/** The same as where a note is put: words that are there several times mean the first place. */
export const firstOf = (place: SavedPlace): ShownSource =>
  'firstWords' in place ? { ...place, takesFirst: true } : place;
