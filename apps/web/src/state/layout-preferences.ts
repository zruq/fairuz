import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Narrowest and widest the chat pane can be dragged, in CSS pixels. */
export const TUTOR_PANE_MIN_WIDTH = 288;
export const TUTOR_PANE_MAX_WIDTH = 1200;

/** The same for the PDF reader's side panel. */
export const READER_PANEL_MIN_WIDTH = 232;
export const READER_PANEL_MAX_WIDTH = 560;
const READER_PANEL_WIDTH = 288;

export type ReaderPanelTab = 'contents' | 'highlights';

/**
 * Window-layout preferences that only matter to this renderer (not study data), so they stay
 * in localStorage instead of the server's settings. Open tabs live in `workbench-tabs.ts`.
 */
interface LayoutPreferencesState {
  sidebarOpen: boolean;
  /** Chat pane width chosen by dragging its edge; `null` follows the window size. */
  tutorWidth: number | null;
  /** What the PDF reader's side panel shows; `null` when closed, as it is until opened once. */
  readerPanel: ReaderPanelTab | null;
  readerPanelWidth: number;
  /** The steps of an item being worked on show above the page. */
  planGuide: boolean;
  /** The chat is beside an answer that has the window. Not at first, and then as they left it. */
  deskChat: boolean;
  toggleSidebar: () => void;
  /** Sets the chat pane width; `null` resets it. */
  setTutorWidth: (width: number | null) => void;
  setReaderPanel: (tab: ReaderPanelTab | null) => void;
  setReaderPanelWidth: (width: number) => void;
  setPlanGuide: (shown: boolean) => void;
  setDeskChat: (shown: boolean) => void;
}

export const useLayoutPreferences = create<LayoutPreferencesState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      tutorWidth: null,
      readerPanel: null,
      readerPanelWidth: READER_PANEL_WIDTH,
      planGuide: true,
      deskChat: false,
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setPlanGuide: (planGuide) => set({ planGuide }),
      setDeskChat: (deskChat) => set({ deskChat }),
      setTutorWidth: (width) =>
        set({
          tutorWidth:
            width === null
              ? null
              : Math.round(Math.min(TUTOR_PANE_MAX_WIDTH, Math.max(TUTOR_PANE_MIN_WIDTH, width))),
        }),
      setReaderPanel: (tab) => set({ readerPanel: tab }),
      setReaderPanelWidth: (width) =>
        set({
          readerPanelWidth: Math.round(
            Math.min(READER_PANEL_MAX_WIDTH, Math.max(READER_PANEL_MIN_WIDTH, width)),
          ),
        }),
    }),
    {
      name: 'fairuz.layout',
      storage: createJSONStorage(() => window.localStorage),
      partialize: (s) => ({
        sidebarOpen: s.sidebarOpen,
        tutorWidth: s.tutorWidth,
        readerPanel: s.readerPanel,
        readerPanelWidth: s.readerPanelWidth,
        planGuide: s.planGuide,
        deskChat: s.deskChat,
      }),
      // Of what is stored, only what is known here.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LayoutPreferencesState>;
        return {
          ...current,
          ...(typeof p.sidebarOpen === 'boolean' ? { sidebarOpen: p.sidebarOpen } : {}),
          ...(typeof p.tutorWidth === 'number' || p.tutorWidth === null
            ? { tutorWidth: p.tutorWidth }
            : {}),
          ...(p.readerPanel === 'contents' || p.readerPanel === 'highlights'
            ? { readerPanel: p.readerPanel }
            : {}),
          ...(typeof p.readerPanelWidth === 'number'
            ? { readerPanelWidth: p.readerPanelWidth }
            : {}),
          ...(typeof p.planGuide === 'boolean' ? { planGuide: p.planGuide } : {}),
          ...(typeof p.deskChat === 'boolean' ? { deskChat: p.deskChat } : {}),
        };
      },
    },
  ),
);
