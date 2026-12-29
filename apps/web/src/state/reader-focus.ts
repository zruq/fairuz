import type { NormalizedBBox, PartEnd, Passage, Spot, StepTarget } from '@fairuz/contracts';
import { create } from 'zustand';
import type { PageRange } from '../lib/page-layout.ts';

/**
 * What is tinted on a page: a passage or a part of the page that the tutor points at,
 * what the learner asked about, a search's matches, words wherever they stand on a page,
 * or what the tutor drew there.
 */
export type ShownText =
  | ShownSource
  | { query: string }
  | { words: string }
  | { drawings: readonly ShownDrawing[] };
/** A drawing by its id, with the request that it was shown for: one reply can draw several. */
export interface ShownDrawing {
  id: string;
  request: number;
}
/**
 * Words, a part of a page of a PDF, a picture by its number on a page of a text, or a known spot. Words
 * that are there several times show nothing, unless the first of those places will do.
 */
export type ShownSource =
  | (Passage & { takesFirst?: boolean })
  | { bbox: NormalizedBBox }
  | { picture: number }
  | { spot: Spot };

/** How long what a link led to is shown: long enough to find it, then the page is to be read. */
export const SOURCE_SHOWN_MS = 4000;

/** Text being shown on a page. Lives in this window only, never saved as a highlight. */
export interface ShownPassage {
  page: number;
  text: ShownText;
  /** Ends by itself, `SOURCE_SHOWN_MS` after it came into view. */
  isBrief: boolean;
  /** A strip lay over it until now, and is seen being lifted. */
  isLifted?: boolean;
  /** Its page has been on screen, so scrolling that page away ends it, unless it is brief. */
  seen: boolean;
  /** New each time it is shown, so the same passage scrolls into view again. */
  request: number;
}

export interface CoveredWords {
  resourceId: string;
  page: number;
  words: string;
}

/** Where to take the reader of a file. */
export interface PartStart {
  resourceId: string;
  page: number;
  after: PartEnd | null;
  request: number;
}

/**
 * What other panes ask the PDF reader to point at once its page is showing: a highlight whose
 * card should open (the reader clears that when it handles it), or text to tint.
 */
interface ReaderFocusState {
  cropId: string | null;
  /** Its comment is what should open, when it has one. */
  isForComment: boolean;
  openCrop: (cropId: string) => void;
  openComment: (cropId: string) => void;
  clear: () => void;
  /** At most one per PDF, by resource id. */
  passages: Readonly<Record<string, ShownPassage>>;
  /** The reply that showed them. */
  passagesTurnId: string | null;
  /** The pages that each reader had on screen last. */
  onScreen: Readonly<Record<string, PageRange>>;
  /**
   * An item is opened for the learner: its passage is shown and earlier ones end. Those from the
   * same reply stay, so a definition keeps its tint when the learner's notes open beside it.
   */
  showItem: (item: StepTarget, turnId?: string) => void;
  /** The learner opens a page from the search palette: its matches are shown, earlier ones end. */
  showMatches: (resourceId: string, page: number, query: string) => void;
  /** The learner follows a link to where something comes from; without `text`, only to its page. */
  showSource: (resourceId: string, page: number, text: ShownSource | null) => void;
  /** Where a part of what is read together begins, until its reader has gone there. */
  part: PartStart | null;
  /** `after` is where the part before it ends, when that is on the same page. */
  showPart: (resourceId: string, page: number, after: PartEnd | null) => void;
  partShown: () => void;
  /** The pages on screen in the reader right now. */
  pagesShown: (resourceId: string, pages: PageRange) => void;
  endPassage: (resourceId: string) => void;
  /** What has a strip over it, by what asks for it. Nothing else that is shown takes one off. */
  covers: Readonly<Record<string, CoveredWords>>;
  /** Covers words wherever they stand on a page, for as long as they are to be remembered. */
  cover: (by: string, place: CoveredWords) => void;
  uncover: (by: string) => void;
  /** Goes to those words, for a moment. A strip stays over them, unless it is `isLifted` now. */
  showWords: (place: CoveredWords, isLifted: boolean) => void;
}

let requests = 0;

function without(passages: ReaderFocusState['passages'], resourceId: string) {
  const { [resourceId]: _ended, ...rest } = passages;
  return rest;
}

/** Opened by the learner: earlier ones end. */
const only = (resourceId: string, page: number, text: ShownText | null, isBrief: boolean) => ({
  passagesTurnId: null,
  passages: text ? { [resourceId]: { page, text, isBrief, seen: false, request: ++requests } } : {},
});

export const useReaderFocus = create<ReaderFocusState>()((set) => ({
  cropId: null,
  isForComment: false,
  openCrop: (cropId) => set({ cropId, isForComment: false }),
  openComment: (cropId) => set({ cropId, isForComment: true }),
  clear: () => set({ cropId: null }),
  passages: {},
  passagesTurnId: null,
  onScreen: {},
  part: null,
  showPart: (resourceId, page, after) =>
    set({ part: { resourceId, page, after, request: ++requests } }),
  partShown: () => set({ part: null }),
  showItem: (item, turnId) =>
    set((state) => {
      const sameReply = turnId !== undefined && turnId === state.passagesTurnId;
      const kept = sameReply ? without(state.passages, item.id) : {};
      const { kind, id, page, passage, drawing } = item;
      const request = ++requests;
      const before = sameReply ? state.passages[id] : undefined;
      // Those that the same reply drew on this page stay beside it.
      const drawn =
        before && before.page === page && 'drawings' in before.text ? before.text.drawings : [];
      const text = drawing
        ? { drawings: [...drawn.filter((one) => one.id !== drawing), { id: drawing, request }] }
        : passage;
      return {
        passagesTurnId: turnId ?? null,
        passages:
          kind === 'pdf' && page && text
            ? {
                ...kept,
                [id]: { page, text, isBrief: false, seen: false, request },
              }
            : kept,
      };
    }),
  showMatches: (resourceId, page, query) => set(only(resourceId, page, { query }, false)),
  showSource: (resourceId, page, text) => set(only(resourceId, page, text, true)),
  pagesShown: (resourceId, { first, last }) =>
    set((state) => {
      const known = state.onScreen[resourceId];
      const onScreen =
        known?.first === first && known.last === last
          ? state.onScreen
          : { ...state.onScreen, [resourceId]: { first, last } };
      const shown = state.passages[resourceId];
      const rest = onScreen === state.onScreen ? state : { onScreen };
      if (!shown) return rest;
      if (shown.page >= first && shown.page <= last) {
        return shown.seen
          ? rest
          : { onScreen, passages: { ...state.passages, [resourceId]: { ...shown, seen: true } } };
      }
      // The reader can change its size as a link is followed, and seem to leave the page. What is
      // shown only briefly ends by itself.
      const isLeft = shown.seen && !shown.isBrief;
      return isLeft ? { onScreen, passages: without(state.passages, resourceId) } : rest;
    }),
  endPassage: (resourceId) =>
    set((state) =>
      state.passages[resourceId] ? { passages: without(state.passages, resourceId) } : state,
    ),
  covers: {},
  cover: (by, place) => set((state) => ({ covers: { ...state.covers, [by]: place } })),
  uncover: (by) =>
    set((state) => {
      const { [by]: _lifted, ...covers } = state.covers;
      return { covers };
    }),
  showWords: ({ resourceId, page, words }, isLifted) =>
    set(() => {
      const shown = only(resourceId, page, { words }, true);
      return {
        ...shown,
        passages: { [resourceId]: { ...shown.passages[resourceId]!, isLifted } },
      };
    }),
}));
