import { create } from 'zustand';
import type { Words } from '../lib/words-on-screen.ts';
import type { OpenedPassage } from './passage-actions.tsx';
import type { AnyPassage } from './plugin.ts';

/** A place in the window that a small view opens under: of the pointer, or of a bar. */
export interface Place {
  x: number;
  y: number;
  width?: number;
}

/** The small view that a plugin's button opened on words outside of files. There is one at a time. */
export const useWordsView = create<{
  opened: { id: string; at: Place; view: OpenedPassage } | null;
}>(() => ({ opened: null }));

export const openWordsView = (view: OpenedPassage, at: Place): void =>
  useWordsView.setState({ opened: { id: crypto.randomUUID(), at, view } });

/** What a plugin gets of words that are not in a file. */
export const passageOfWords = ({ text, sentences }: Words, projectId: string): AnyPassage => ({
  text,
  sentences,
  projectId,
  file: null,
  page: null,
  pageName: null,
});
