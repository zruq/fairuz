import { type TextMenu, TextMenuSchema } from '@fairuz/contracts';
import { create } from 'zustand';
import type { FairuzTextMenuBridge } from '../global.d.ts';
import { type Words, wordsAt } from '../lib/words-on-screen.ts';

/** Something a plugin does with words that are not in a file. */
export interface WordsRow {
  key: string;
  label: string;
  /** Said for a moment once it is done. Without it the menu closes right away. */
  done?: string | undefined;
  /** `at` is where in the window. False when there is nothing to say: it failed, or opened a view. */
  run: (words: Words, at: { x: number; y: number }) => Promise<boolean>;
}

interface TextMenuState {
  /** The right click whose menu is open: on text, a link or a picture. */
  clicked: (TextMenu & { words: Words | null }) | null;
  /** From the plugins that are on. The menu is outside of the workbench, where they are known. */
  forWords: readonly WordsRow[];
}
export const useTextMenu = create<TextMenuState>(() => ({ clicked: null, forWords: [] }));
/** Once per page. */
export function followTextMenu(bridge: Pick<FairuzTextMenuBridge, 'onOpen'>): void {
  bridge.onOpen((value) => {
    const { data } = TextMenuSchema.safeParse(value);
    if (!data) return;
    const words = useTextMenu.getState().forWords.length > 0 ? wordsAt(data) : null;
    // The shell tells of every right click. Most outside of fields are on nothing.
    const isOnSomething = data.isField || data.link || data.picture || data.can.length || words;
    if (isOnSomething) useTextMenu.setState({ clicked: { ...data, words } });
  });
}
